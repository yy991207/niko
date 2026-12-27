// Markdown 渲染后的 HTML 转安全 DOM 片段：过滤可执行标签、事件属性与危险协议，避免直接写 innerHTML

const BLOCKED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'LINK',
  'META',
  'BASE',
  'FORM',
])

const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href'])

// 递归清理单个节点：移除危险标签、事件属性和 javascript: 等链接
function sanitizeNode(node: Node): void {
  if (node.nodeType === Node.COMMENT_NODE) {
    node.parentNode?.removeChild(node)
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return
  const element = node as Element
  if (BLOCKED_TAGS.has(element.tagName)) {
    element.remove()
    return
  }
  for (const attribute of [...element.attributes]) {
    const name = attribute.name.toLowerCase()
    if (name.startsWith('on') || name === 'style') {
      element.removeAttribute(attribute.name)
      continue
    }
    if (URL_ATTRIBUTES.has(name) && /^\s*(javascript|vbscript|data):/i.test(attribute.value)) {
      const isSafeImage = name === 'src' && /^data:image\//i.test(attribute.value)
      if (!isSafeImage) element.removeAttribute(attribute.name)
    }
  }
  for (const child of [...element.childNodes]) sanitizeNode(child)
}

export function createSafeMarkdownFragment(html: string): DocumentFragment {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const fragment = document.createDocumentFragment()
  for (const node of [...parsed.body.childNodes]) {
    sanitizeNode(node)
    if (node.parentNode === parsed.body) fragment.append(document.importNode(node, true))
  }
  return fragment
}
