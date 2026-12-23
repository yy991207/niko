import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import type { McpServerEntry } from '@earendil-works/pi-coding-agent'
import { getDb } from '../database'
import { mcpServers } from '../database/schema'
import { decryptKey, encryptKey } from './settings'
import type {
  McpServerConfigDTO,
  McpServerInput,
  McpTestResult,
  SaveMcpInput,
} from '@shared/schemas/settings.schema'

// 落库的服务器配置（整段 JSON 用系统加密存储，避免明文保存环境变量/请求头里的令牌）
interface StoredMcpConfig {
  transport: 'stdio' | 'http'
  command: string
  args: string[]
  env: Record<string, string>
  url: string
  headers: Record<string, string>
}

// 校验并规整表单输入：stdio 必须有命令，http 必须是 http(s) 地址
function normalizeInput(input: McpServerInput): StoredMcpConfig {
  if (input.transport === 'stdio') {
    const command = input.command.trim()
    if (!command) throw new Error('请填写启动命令（如 npx）')
    return {
      transport: 'stdio',
      command,
      args: input.args.map((item) => item.trim()).filter((item) => item.length > 0),
      env: input.env,
      url: '',
      headers: {},
    }
  }
  const url = input.url.trim()
  if (!/^https?:\/\//i.test(url)) throw new Error('请填写以 http:// 或 https:// 开头的服务地址')
  return {
    transport: 'http',
    command: '',
    args: [],
    env: {},
    url,
    headers: input.headers,
  }
}

async function toDTO(row: typeof mcpServers.$inferSelect): Promise<McpServerConfigDTO> {
  const plain = await decryptKey(row.encryptedConfig)
  let config: StoredMcpConfig | null = null
  try {
    config = plain ? (JSON.parse(plain) as StoredMcpConfig) : null
  } catch {
    config = null
  }
  return {
    id: row.id,
    name: row.name,
    transport: config?.transport ?? 'stdio',
    command: config?.command ?? '',
    args: config?.args ?? [],
    env: config?.env ?? {},
    url: config?.url ?? '',
    headers: config?.headers ?? {},
    enabled: row.enabled === 1,
    createdAt: row.createdAt,
  }
}

export async function listMcpServers(): Promise<McpServerConfigDTO[]> {
  const rows = getDb().select().from(mcpServers).orderBy(asc(mcpServers.createdAt)).all()
  return Promise.all(rows.map(toDTO))
}

export async function saveMcpServer(input: SaveMcpInput): Promise<McpServerConfigDTO> {
  const config = normalizeInput(input)
  const name = input.name.trim()
  const db = getDb()
  const duplicated = db
    .select()
    .from(mcpServers)
    .all()
    .find((row) => row.name === name && row.id !== input.id)
  if (duplicated) throw new Error(`已存在同名的 MCP 服务器：${name}`)

  const encryptedConfig = await encryptKey(JSON.stringify(config))
  if (input.id) {
    const row = db.select().from(mcpServers).where(eq(mcpServers.id, input.id)).get()
    if (!row) throw new Error('MCP 服务器配置不存在')
    const next = { ...row, name, encryptedConfig, enabled: input.enabled ? 1 : 0 }
    db.update(mcpServers)
      .set({ name, encryptedConfig, enabled: next.enabled })
      .where(eq(mcpServers.id, input.id))
      .run()
    return toDTO(next)
  }
  const row = {
    id: randomUUID(),
    name,
    encryptedConfig,
    enabled: input.enabled ? 1 : 0,
    createdAt: Date.now(),
  }
  db.insert(mcpServers).values(row).run()
  return toDTO(row)
}

export function deleteMcpServer(id: string): void {
  getDb().delete(mcpServers).where(eq(mcpServers.id, id)).run()
}

// 供 Agent 调用：把启用的服务器转成 Pi MCP 扩展需要的条目（exposure=direct，工具直接声明给模型）
export async function getEnabledMcpEntries(): Promise<McpServerEntry[]> {
  const rows = getDb().select().from(mcpServers).where(eq(mcpServers.enabled, 1)).all()
  const entries: McpServerEntry[] = []
  for (const row of rows) {
    const dto = await toDTO(row)
    if (dto.transport === 'stdio') {
      if (!dto.command) continue
      entries.push({
        name: dto.name,
        source: 'ai-tutor-settings',
        config: {
          command: dto.command,
          args: dto.args,
          env: dto.env,
          exposure: 'direct',
          description: `用户配置的 MCP 服务器 ${dto.name}`,
        } as McpServerEntry['config'],
      })
    } else {
      if (!dto.url) continue
      entries.push({
        name: dto.name,
        source: 'ai-tutor-settings',
        config: {
          url: dto.url,
          headers: dto.headers,
          exposure: 'direct',
          description: `用户配置的 MCP 服务器 ${dto.name}`,
        } as McpServerEntry['config'],
      })
    }
  }
  return entries
}

// 测试连接：按表单当前值真实连一次，拿到工具清单后立即断开（stdio 子进程由这里拉起并回收）
export async function testMcpServer(input: McpServerInput): Promise<McpTestResult> {
  let config: StoredMcpConfig
  try {
    config = normalizeInput(input)
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : '配置不合法', tools: [] }
  }
  const mcp = await import('@earendil-works/pi-mcp')
  const client = new mcp.McpClient({
    name: 'ai-tutor',
    version: '1.0.0',
    connectTimeoutMs: 15000,
    requestTimeoutMs: 15000,
  })
  let stderrTail = ''
  try {
    const transport =
      config.transport === 'stdio'
        ? new mcp.StdioTransport({
            command: config.command,
            args: config.args,
            env: config.env,
            stderr: 'pipe',
            onStderr: (chunk) => {
              stderrTail = (stderrTail + chunk).slice(-300)
            },
          })
        : new mcp.StreamableHttpTransport({ url: config.url, headers: config.headers })
    await client.connect(transport)
    const tools = await client.listTools()
    return {
      ok: true,
      message: `连接成功，发现 ${tools.length} 个工具`,
      tools: tools.map((tool) => tool.name),
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err)
    const detail = (stderrTail.trim() || raw).slice(0, 200)
    return { ok: false, message: `连接失败：${detail}`, tools: [] }
  } finally {
    try {
      await client.close()
    } catch {
      // 连接未建立时关闭失败可忽略
    }
  }
}
