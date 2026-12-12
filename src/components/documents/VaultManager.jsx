import { useState } from "react";
import { FileLock2, Upload, WifiOff } from "lucide-react";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import { cacheDocumentForOffline, deleteOfflineDocument, deleteTravelDocument, getOfflineDocuments, saveTravelDocumentOffline, uploadTravelDocument } from "../../services/documentService";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import EmptyState from "../ui/EmptyState";
import { Input } from "../ui/Field";
import BoardingPass from "./BoardingPass";
import DocumentFilePicker from "./DocumentFilePicker";
import DocumentPreview from "./DocumentPreview";
import VaultDocumentList from "./VaultDocumentList";
import useVaultDocuments from "./useVaultDocuments";
import getErrorMessage from "../../utils/getErrorMessage";

export default function VaultManager() {
  const { session } = useAdminAuth();
  const { tripId, role } = useTrip();
  const vault = useVaultDocuments();
  const [title, setTitle] = useState("");
  const [freeFile, setFreeFile] = useState(null);
  const [slotFiles, setSlotFiles] = useState({});
  const [saving, setSaving] = useState("");
  // Même périmètre que les policies Storage : l'organisateur, ou l'auteur du fichier.
  const canDelete = (document) => role === "admin" || !(document.user_id ?? document.userId) || (document.user_id ?? document.userId) === session?.user?.id;

  async function upload(file, documentTitle, slotKey, busyKey) {
    if (!session?.user?.id) {
      vault.setError("Votre session a expiré. Reconnectez-vous avant d'importer un document.");
      return;
    }
    if (vault.offline) {
      vault.setError("Reconnectez-vous pour importer ou remplacer un document.");
      return;
    }
    vault.setError("");
    setSaving(busyKey);
    try {
      const saved = await uploadTravelDocument({ tripId, file, title: documentTitle, slotKey, userId: session.user.id });
      const warnings = [];
      if (slotKey) {
        try {
          const oldOfflineFiles = (await getOfflineDocuments()).filter((document) => document.tripId === tripId && document.slotKey === slotKey && document.id !== saved.id);
          for (const oldFile of oldOfflineFiles) await deleteOfflineDocument(oldFile.id);
        } catch (cleanupError) {
          warnings.push(`L'ancienne copie hors ligne n'a pas pu être nettoyée : ${getErrorMessage(cleanupError)}`);
        }
        try {
          const { persistent } = await saveTravelDocumentOffline(saved, saved.compressedFile);
          if (!persistent) warnings.push("Le navigateur ne garantit pas la conservation de la copie hors ligne après un nettoyage du stockage.");
        } catch (offlineError) {
          warnings.push(`La copie hors ligne n'a pas pu être enregistrée : ${getErrorMessage(offlineError)}`);
        }
      }
      vault.setOfflineWarning(warnings.join(" "));
      await vault.refresh();
      if (slotKey) setSlotFiles((current) => ({ ...current, [slotKey]: null }));
      else {
        setFreeFile(null);
        setTitle("");
      }
    } catch (uploadError) {
      vault.setError(`Impossible d'importer le document. ${getErrorMessage(uploadError)}`);
    } finally {
      setSaving("");
    }
  }

  async function handleDownload(document) {
    vault.setBusy(document.id);
    vault.setError("");
    vault.setOfflineWarning("");
    try {
      const persistent = await cacheDocumentForOffline(document);
      await vault.refresh();
      if (!persistent) vault.setOfflineWarning("Le document est enregistré hors ligne, mais le navigateur ne garantit pas sa conservation après un nettoyage du stockage.");
    } catch (downloadError) {
      vault.setError(getErrorMessage(downloadError));
    } finally {
      vault.setBusy("");
    }
  }

  async function handleDelete(document) {
    if (!window.confirm(`Supprimer « ${document.title} » du coffre-fort ?`)) return;
    vault.setBusy(document.id);
    vault.setError("");
    try {
      if (vault.documents.some((item) => item.id === document.id)) await deleteTravelDocument(tripId, document);
      else await deleteOfflineDocument(document.id);
      await vault.refresh();
    } catch (deleteError) {
      vault.setError(`Impossible de supprimer le document. ${getErrorMessage(deleteError)}`);
    } finally {
      vault.setBusy("");
    }
  }

  return (
    <div className="space-y-8">
      <Alert>Images JPEG, PNG ou WebP uniquement · 15 Mo maximum par image. Elles sont compressées avant l'envoi (300 Ko max). Astuce : faites une capture d'écran de vos billets PDF.</Alert>
      {vault.offline && <Alert tone="warning" icon={WifiOff}>Hors connexion : les documents enregistrés sur cet appareil restent consultables, mais les imports et suppressions sont désactivés.</Alert>}
      {vault.offlineWarning && <Alert tone="warning">{vault.offlineWarning}</Alert>}
      {vault.error && <Alert tone="error">{vault.error}</Alert>}

      <section>
        <h2 className="mb-4 text-xl font-semibold text-fg">Billets aller & retour</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {vault.documentSlots.map((slot) => {
            const existing = vault.documents.find((document) => document.slot_key === slot.key)
              ?? vault.savedOffline.find((document) => document.slotKey === slot.key);
            const selectedFile = slotFiles[slot.key] ?? null;
            const offline = Boolean(existing) && vault.savedOffline.some((document) => document.id === existing.id);
            return (
              <BoardingPass key={slot.key} slot={slot} document={existing} offline={offline}>
                {existing && <p className="truncate text-xs text-muted">Document actuel : {existing.title}</p>}
                <DocumentFilePicker selectedFile={selectedFile} disabled={vault.offline || saving === slot.key} onFile={(file) => setSlotFiles((current) => ({ ...current, [slot.key]: file }))} />
                <Button type="button" icon={Upload} loading={saving === slot.key} variant="secondary" className="w-full" disabled={vault.offline || !selectedFile} onClick={() => void upload(selectedFile, slot.title, slot.key, slot.key)}>
                  {saving === slot.key ? "Importation…" : existing ? "Remplacer le billet" : "Importer le billet"}
                </Button>
              </BoardingPass>
            );
          })}
        </div>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold text-fg">Autres documents</h2>
        <Card as="form" onSubmit={(event) => { event.preventDefault(); void upload(freeFile, title, null, "free"); }} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Input label="Nom du document" required maxLength={120} value={title} disabled={vault.offline} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Réservation du logement" />
          <DocumentFilePicker selectedFile={freeFile} disabled={vault.offline || saving === "free"} onFile={setFreeFile} />
          <Button type="submit" icon={Upload} loading={saving === "free"} disabled={vault.offline || !freeFile}>{saving === "free" ? "Importation…" : "Importer"}</Button>
        </Card>
      </section>

      <section>
        <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-xl font-semibold text-fg">Tous les documents du voyage</h2><Badge tone="mint">{vault.displayedDocuments.length} fichier{vault.displayedDocuments.length === 1 ? "" : "s"}</Badge></div>
        {vault.displayedDocuments.length
          ? <VaultDocumentList documents={vault.displayedDocuments} savedOffline={vault.savedOffline} busy={vault.busy} onDownload={handleDownload} onPreview={vault.handlePreview} onDelete={handleDelete} canDelete={canDelete} />
          : <EmptyState icon={FileLock2} title="Aucun document enregistré pour le moment." />}
      </section>
      <DocumentPreview preview={vault.preview} onClose={vault.closePreview} />
    </div>
  );
}
