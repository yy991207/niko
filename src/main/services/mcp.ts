import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import { getDb } from '../database'
import { accounts, mcpServers } from '../database/schema'
import { requireAccountId } from './auth'
import { decryptKey, encryptKey } from './settings'
import type {
  McpImportResult,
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

// 服务器名只允许字母、数字、下划线、连字符（Pi 用它拼工具名 mcp__<server>__<tool>）
const MCP_NAME_PATTERN = /^[A-Za-z0-9_-]{1,40}$/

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
  const ownerId = requireAccountId()
  const rows = getDb()
    .select()
    .from(mcpServers)
    .where(eq(mcpServers.ownerId, ownerId))
    .orderBy(asc(mcpServers.createdAt))
    .all()
  return Promise.all(rows.map(toDTO))
}

export async function saveMcpServer(input: SaveMcpInput): Promise<McpServerConfigDTO> {
  const config = normalizeInput(input)
  const ownerId = requireAccountId()
  const name = input.name.trim()
  const db = getDb()
  const duplicated = db
    .select()
    .from(mcpServers)
    .where(eq(mcpServers.ownerId, ownerId))
    .all()
    .find((row) => row.name === name && row.id !== input.id)
  if (duplicated) throw new Error(`已存在同名的 MCP 服务器：${name}`)

  const encryptedConfig = await encryptKey(JSON.stringify(config))
  if (input.id) {
    const row = db
      .select()
      .from(mcpServers)
      .where(and(eq(mcpServers.id, input.id), eq(mcpServers.ownerId, ownerId)))
      .get()
    if (!row) throw new Error('MCP 服务器配置不存在')
    const next = { ...row, name, encryptedConfig, enabled: input.enabled ? 1 : 0 }
    db.update(mcpServers)
      .set({ name, encryptedConfig, enabled: next.enabled })
      .where(and(eq(mcpServers.id, input.id), eq(mcpServers.ownerId, ownerId)))
      .run()
    return toDTO(next)
  }
  const row = {
    id: randomUUID(),
    ownerId,
    name,
    encryptedConfig,
    enabled: input.enabled ? 1 : 0,
    createdAt: Date.now(),
  }
  db.insert(mcpServers).values(row).run()
  return toDTO(row)
}

export function deleteMcpServer(id: string): void {
  const ownerId = requireAccountId()
  const result = getDb()
    .delete(mcpServers)
    .where(and(eq(mcpServers.id, id), eq(mcpServers.ownerId, ownerId)))
    .run()
  if (result.changes === 0) throw new Error('MCP 配置不存在')
}

// 旧数据迁移：把未归属账户（owner_id = ''）的 MCP 配置归给 accounts 表里最早的账户，无账户时不动
export function migrateLegacyMcpOwners(): void {
  const earliest = getDb()
    .select({ id: accounts.id })
    .from(accounts)
    .orderBy(asc(accounts.createdAt))
    .limit(1)
    .get()
  if (!earliest) return
  getDb()
    .update(mcpServers)
    .set({ ownerId: earliest.id })
    .where(eq(mcpServers.ownerId, ''))
    .run()
}

// 供 agent 工具调用：按当前账户 + 名称安装（已存在则更新配置并启用，保留 id 与 createdAt）
export async function installMcpServerForAgent(
  input: McpServerInput & { name: string }
): Promise<{ name: string; updated: boolean }> {
  const name = input.name.trim()
  if (!MCP_NAME_PATTERN.test(name)) throw new Error('名称只能包含字母、数字、下划线和连字符')
  const config = normalizeInput(input)
  const ownerId = requireAccountId()
  const encryptedConfig = await encryptKey(JSON.stringify(config))
  const db = getDb()
  const existing = db
    .select()
    .from(mcpServers)
    .where(and(eq(mcpServers.ownerId, ownerId), eq(mcpServers.name, name)))
    .get()
  if (existing) {
    db.update(mcpServers)
      .set({ encryptedConfig, enabled: 1 })
      .where(and(eq(mcpServers.id, existing.id), eq(mcpServers.ownerId, ownerId)))
      .run()
    return { name, updated: true }
  }
  db.insert(mcpServers)
    .values({
      id: randomUUID(),
      ownerId,
      name,
      encryptedConfig,
      enabled: 1,
      createdAt: Date.now(),
    })
    .run()
  return { name, updated: false }
}

// 供 Agent 调用：把启用的 MCP 服务器同步成 pi-mcp-adapter 的配置文件（mcp-adapter.json），
// 写入 agentDir 并返回序列化内容（用于会话签名判断配置是否变化）；
// directTools 用 'search'：工具不常驻上下文，由模型按需搜索激活，避免大量 MCP 工具撑爆上下文窗口
export async function syncMcpServersToPiAdapter(agentDir: string): Promise<string> {
  const ownerId = requireAccountId()
  const rows = getDb()
    .select()
    .from(mcpServers)
    .where(and(eq(mcpServers.ownerId, ownerId), eq(mcpServers.enabled, 1)))
    .all()
  const servers: Record<string, Record<string, unknown>> = {}
  for (const row of rows) {
    const dto = await toDTO(row)
    const description = `用户配置的 MCP 服务器 ${dto.name}`
    if (dto.transport === 'stdio') {
      if (!dto.command) continue
      servers[dto.name] = {
        command: dto.command,
        args: dto.args,
        env: dto.env,
        description,
        directTools: 'search',
      }
    } else {
      if (!dto.url) continue
      servers[dto.name] = {
        url: dto.url,
        headers: dto.headers,
        description,
        directTools: 'search',
      }
    }
  }
  const content = JSON.stringify({ mcpServers: servers }, null, 2)
  await mkdir(agentDir, { recursive: true })
  await writeFile(join(agentDir, 'mcp-adapter.json'), content, 'utf-8')
  return content
}

// 解析 mcp.json 风格的 JSON（{"mcpServers":{"名称":{"command","args","env"} 或 {"url","headers"}}}），
// 逐个按服务器名新增或覆盖；单条不合法时跳过并在 errors 里说明原因
export async function importMcpServers(jsonText: string): Promise<McpImportResult> {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('JSON 解析失败，请检查格式是否正确')
  }
  const servers = (parsed as { mcpServers?: unknown } | null)?.mcpServers
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) {
    throw new Error('JSON 里缺少 mcpServers 对象（格式：{"mcpServers":{"名称":{...}}}）')
  }
  const entries = Object.entries(servers as Record<string, unknown>)
  if (entries.length === 0) throw new Error('mcpServers 里没有可导入的服务器')

  const ownerId = requireAccountId()
  const existingRows = getDb()
    .select()
    .from(mcpServers)
    .where(eq(mcpServers.ownerId, ownerId))
    .all()
  const imported: string[] = []
  const errors: string[] = []
  const asString = (value: unknown): string => (typeof value === 'string' ? value : '')
  const asStringArray = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  const asStringRecord = (value: unknown): Record<string, string> => {
    const out: Record<string, string> = {}
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        if (typeof val === 'string') out[key] = val
      }
    }
    return out
  }

  for (const [name, rawConfig] of entries) {
    try {
      if (!MCP_NAME_PATTERN.test(name)) throw new Error('名称只能包含字母、数字、下划线和连字符')
      if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
        throw new Error('配置必须是对象')
      }
      const cfg = rawConfig as Record<string, unknown>
      const command = asString(cfg.command).trim()
      const url = asString(cfg.url).trim()
      // 有 command 按 stdio 处理，否则按 url 走 http（与 mcp.json 约定一致）
      const transport: 'stdio' | 'http' = command ? 'stdio' : 'http'
      if (transport === 'http' && !/^https?:\/\//i.test(url)) {
        throw new Error('缺少 command，或 url 不是以 http:// / https:// 开头')
      }
      const existingRow = existingRows.find((row) => row.name === name)
      await saveMcpServer({
        id: existingRow?.id,
        name,
        transport,
        command: transport === 'stdio' ? command : '',
        args: transport === 'stdio' ? asStringArray(cfg.args) : [],
        env: transport === 'stdio' ? asStringRecord(cfg.env) : {},
        url: transport === 'http' ? url : '',
        headers: transport === 'http' ? asStringRecord(cfg.headers) : {},
        enabled: cfg.enabled === false ? false : true,
      })
      imported.push(name)
    } catch (err) {
      errors.push(`${name}：${err instanceof Error ? err.message : '配置不合法'}`)
    }
  }
  return { imported, errors }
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
