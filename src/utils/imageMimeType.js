const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const typeByExtension = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export default function getSupportedImageMimeType(file) {
  if (supportedTypes.has(file.type)) return file.type;
  if (!file.type || file.type === "application/octet-stream") {
    return typeByExtension[file.name?.split(".").pop()?.toLowerCase()] ?? null;
  }
  return null;
}
