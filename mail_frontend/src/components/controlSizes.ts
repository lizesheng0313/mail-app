// 输入框与下拉按钮共用边框高度、字号和圆角，左右留白按图标分别设置。
export const controlSizes = {
  xs: { base: 'h-7 rounded text-xs', input: 'px-1.5', select: 'pl-1.5 pr-5', arrow: 'pr-1' },
  compact: { base: 'h-8 rounded text-xs', input: 'px-2', select: 'pl-2 pr-7', arrow: 'pr-2' },
  sm: { base: 'h-10 rounded-lg text-sm', input: 'px-3', select: 'pl-3 pr-9', arrow: 'pr-3' },
  md: { base: 'h-[46px] rounded-lg text-sm', input: 'px-4', select: 'pl-4 pr-10', arrow: 'pr-3' },
  lg: { base: 'h-[58px] rounded-lg text-base', input: 'px-4', select: 'pl-4 pr-10', arrow: 'pr-3' }
} as const

export type ControlSize = keyof typeof controlSizes
export const defaultControlSize = 'md' as const
