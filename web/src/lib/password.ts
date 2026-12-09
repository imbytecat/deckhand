import { z } from 'zod'

const bytes = (s: string) => new TextEncoder().encode(s).length

/** What the server accepts: 8 to 72 bytes (the limit of the hash), which is fewer characters for Chinese text. */
export const passwordSchema = z
  .string()
  .refine((s) => bytes(s) >= 8, '密码太短：至少 8 个字符（一个汉字算 3 个）')
  .refine((s) => bytes(s) <= 72, '密码太长：最多 72 个字符（一个汉字算 3 个）')

export const passwordOk = (s: string) => passwordSchema.safeParse(s).success
