/**
 * Card faces are kept by the server, not in the wallet: the picture is uploaded once, cropped and
 * scaled there, and the card keeps only its address. These helpers just check what the user picked
 * and hand the file over.
 */

/** The size limits and formats the server can read. */
const accepted = ['image/png', 'image/jpeg', 'image/webp']
const maxBytes = 24 * 1024 * 1024

/** Reads a file the user picked, refusing what the server cannot use. */
export function readPicture(file: File): Promise<Blob> {
  if (!accepted.includes(file.type)) return Promise.reject(new Error('请选择 PNG、JPEG 或 WebP 图片'))
  if (file.size > maxBytes) return Promise.reject(new Error('请选择 24 MB 以内的图片'))
  return Promise.resolve(file)
}
