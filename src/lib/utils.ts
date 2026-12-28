import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const MAX_FILE_MB = 5        // reject anything over 5 MB before even trying
const MAX_WIDTH_PX = 1080    // resize down to this width if wider
const JPEG_QUALITY = 0.82    // good quality, significant size reduction

export const IMAGE_MAX_MB = MAX_FILE_MB

/**
 * Validates file size, then resizes and compresses the image to a JPEG.
 * Returns a new File ready for upload, or throws an error string.
 */
export async function compressImage(file: File): Promise<File> {
  const mb = file.size / 1024 / 1024
  if (mb > MAX_FILE_MB) {
    throw new Error(`Image is too large (${mb.toFixed(1)} MB). Max allowed is ${MAX_FILE_MB} MB.`)
  }

  return new Promise((resolve, reject) => {
    const img = new Image()
    const objectUrl = URL.createObjectURL(file)

    img.onload = () => {
      URL.revokeObjectURL(objectUrl)

      const scale = img.width > MAX_WIDTH_PX ? MAX_WIDTH_PX / img.width : 1
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)

      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

      canvas.toBlob(
        (blob) => {
          if (!blob) return reject(new Error('Image compression failed.'))
          const compressed = new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), {
            type: 'image/jpeg',
          })
          resolve(compressed)
        },
        'image/jpeg',
        JPEG_QUALITY
      )
    }

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Could not read the image file.'))
    }

    img.src = objectUrl
  })
}
