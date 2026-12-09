/**
 * Card faces are kept by the server, not in the wallet: the picture is uploaded once, cropped and
 * scaled there, and the card keeps only its address. This only checks what the user picked.
 */

/** The formats and size the server can read. */
const accepted = ['image/png', 'image/jpeg', 'image/webp']
const maxBytes = 24 * 1024 * 1024

/** Why the server would refuse this file, or null when it can be uploaded. */
export function pictureProblem(file: File): string | null {
  if (!accepted.includes(file.type)) return '请选择 PNG、JPEG 或 WebP 图片'
  if (file.size > maxBytes) return '请选择 24 MB 以内的图片'
  return null
}
