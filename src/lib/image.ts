const SUPPORTED_IMAGE_MIME = /^image\/(jpeg|jpg|png|webp|gif|bmp|avif)$/i;
const EXTENSION_MIME_MAP: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  avif: "image/avif",
};

/**
 * Some desktop webviews report an empty or generic MIME type for local files.
 * Fall back to the extension in that case so image uploads still work.
 */
export function getImageMimeType(file: File): string | null {
  if (SUPPORTED_IMAGE_MIME.test(file.type)) return file.type.toLowerCase();
  if (!file.type || file.type === "application/octet-stream") {
    const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
    return extension ? EXTENSION_MIME_MAP[extension] || null : null;
  }
  return null;
}

export function isSupportedImageFile(file: File): boolean {
  return Boolean(getImageMimeType(file));
}

function normalizeImageDataUrl(dataUrl: string, file: File): string {
  const mime = getImageMimeType(file);
  if (!mime || dataUrl.startsWith(`data:${mime};`)) return dataUrl;
  return dataUrl.replace(/^data:[^;,]*/, `data:${mime}`);
}

export function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(normalizeImageDataUrl(String(reader.result || ""), file));
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}

export async function compressImage(file: File, maxSizeMB = 0.5, maxDimension = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const image = new Image();
      image.src = normalizeImageDataUrl(String(event.target?.result || ""), file);
      image.onload = () => {
        const canvas = document.createElement("canvas");
        let width = image.width;
        let height = image.height;

        if (width > height && width > maxDimension) {
          height = (height * maxDimension) / width;
          width = maxDimension;
        } else if (height > maxDimension) {
          width = (width * maxDimension) / height;
          height = maxDimension;
        }

        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context?.drawImage(image, 0, 0, width, height);

        const compressed = canvas.toDataURL("image/jpeg", 0.7);
        if (compressed.length > maxSizeMB * 1024 * 1024) {
          reject(new Error("Avatar is too large after compression"));
        } else {
          resolve(compressed);
        }
      };
      image.onerror = reject;
    };
    reader.onerror = reject;
  });
}
