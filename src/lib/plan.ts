// 用量限制集中在這裡。之後開始收費時，只要新增方案，並依 workspaces.plan 取用
export type Plan = { drafts: number };
const PLANS: Record<string, Plan> = { free: { drafts: 30 } };
export const planOf = (name: string): Plan => PLANS[name] ?? PLANS.free;
