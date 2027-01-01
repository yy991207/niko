import { z } from 'zod3'
import { createComponentImplementation } from '@a2ui/react'
import { Catalog, basicCatalog } from '@a2ui/web_core/v1_0'
import { ScrollArea } from '../ui/scroll-area'

// A2UI 表格组件属性：列头、行数据（字符串二维数组）与可选标题
const TableApi = {
  name: 'Table',
  schema: z.object({
    caption: z.string().optional(),
    columns: z.array(z.string()),
    rows: z.array(z.array(z.string())),
  }),
}

// 自定义 Table 组件：把 A2UI 表格数据渲染成原生表格，支持横向滚动
const TableComponent = createComponentImplementation(TableApi, ({ props }) => {
  const columns = Array.isArray(props.columns) ? (props.columns as string[]) : []
  const rows = Array.isArray(props.rows) ? (props.rows as string[][]) : []
  const caption = typeof props.caption === 'string' ? props.caption : ''
  if (columns.length === 0) return null
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border">
      {caption && (
        <div className="border-b border-border bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-foreground">
          {caption}
        </div>
      )}
      <ScrollArea className="max-h-[420px]" horizontal>
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-muted/60">
            <tr>
              {columns.map((column, index) => (
                <th
                  key={`${column}-${index}`}
                  className="whitespace-nowrap border-b border-border px-2.5 py-1.5 font-medium text-foreground"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-border last:border-b-0">
                {columns.map((_, cellIndex) => (
                  <td
                    key={cellIndex}
                    className="border-r border-border px-2.5 py-1.5 align-top text-foreground last:border-r-0"
                  >
                    {row[cellIndex] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollArea>
    </div>
  )
})

// 在基础目录上扩展 Table 组件，沿用基础 catalogId，模型无需额外声明 catalogId
export const chatCatalog = new Catalog(
  basicCatalog.id,
  '1.0',
  [...basicCatalog.components.values(), TableComponent],
  [...basicCatalog.functions.values()]
)
