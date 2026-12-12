export default function getErrorMessage(error) {
  const message = error?.message || error?.error_description;
  return typeof message === "string" && message.trim() ? message : "Une erreur est survenue";
}
