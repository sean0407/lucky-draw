import type { Entry } from './types';
export const signupEntry = (s: { id: string; name: string; at: string; bonus?: number }): Entry => ({ source: 'form', id: s.id, name: s.name, text: '', time: s.at, tags: [], ...(s.bonus && { bonus: s.bonus }) });
