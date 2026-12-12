import Modal from "../ui/Modal";

export default function DocumentPreview({ preview, onClose }) {
  return (
    <Modal open={Boolean(preview)} onClose={onClose} size="xl" title={preview?.title ?? "Document"} closeLabel="Fermer l'aperçu">
      {preview && <div className="flex justify-center"><img src={preview.url} alt={preview.title} className="max-h-[70dvh] max-w-full rounded-xl object-contain" /></div>}
    </Modal>
  );
}
