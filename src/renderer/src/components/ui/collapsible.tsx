import * as React from 'react'
import * as CollapsiblePrimitive from '@radix-ui/react-collapsible'

// 折叠面板基础组件（Radix Collapsible），供 Trace 等组合组件使用
const Collapsible = CollapsiblePrimitive.Root
const CollapsibleTrigger = CollapsiblePrimitive.CollapsibleTrigger
const CollapsibleContent = CollapsiblePrimitive.CollapsibleContent

export { Collapsible, CollapsibleTrigger, CollapsibleContent }
