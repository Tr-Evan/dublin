import { useState } from "react";
import { CheckCircle2, CloudDownload, CloudOff, Eye, FileLock2, Upload, WifiOff } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Card from "../ui/Card";
import EmptyState from "../ui/EmptyState";
import PageHeader from "../ui/PageHeader";
import Tabs from "../ui/Tabs";
import BoardingPass from "./BoardingPass";
import VaultManager from "./VaultManager";
import DocumentPreview from "./DocumentPreview";
import VaultDocumentList from "./VaultDocumentList";
import useVaultDocuments from "./useVaultDocuments";
import { useTrip } from "../../contexts/TripContext";

export default function DocumentVault() {
  const { role, tripId } = useTrip();
  if (role === "relative") {
    return (
      <Card as="section" padding="lg" className="mx-auto max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Réservé aux voyageurs</p>
        <h1 className="mt-3 text-2xl font-semibold text-fg">Coffre-fort privé</h1>
        <p className="mt-2 text-sm leading-6 text-muted">Les documents de voyage peuvent contenir des informations personnelles. Ils sont réservés à l'organisateur et aux voyageurs.</p>
      </Card>
    );
  }
  return <WriterVault key={tripId} storageKey={`trip:${tripId}:vault-view`} />;
}

// Un seul volet est monté à la fois : chacun a son propre état de coffre-fort.
function WriterVault({ storageKey }) {
  // Mémorisé : sur mobile, le sélecteur de fichiers peut recharger la page.
  const [view, setView] = useState(() => {
    try {
      return window.localStorage.getItem(storageKey) === "manage" ? "manage" : "read";
    } catch (storageError) {
      console.warn("Impossible de restaurer le volet du coffre-fort.", storageError);
      return "read";
    }
  });

  function selectView(nextView) {
    setView(nextView);
    try {
      window.localStorage.setItem(storageKey, nextView);
    } catch (storageError) {
      console.warn("Impossible de mémoriser le volet du coffre-fort.", storageError);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PageHeader eyebrow="Privé" icon={FileLock2} title="Coffre-fort billets" description="Billets et réservations, à enregistrer sur cet appareil avant le départ pour les retrouver sans réseau.">
        <Tabs label="Coffre-fort" className="mt-6 max-w-md" value={view} onChange={selectView} items={[{ value: "read", label: "Mes billets", icon: Eye }, { value: "manage", label: "Ajouter un document", icon: Upload }]} />
      </PageHeader>
      {view === "read" ? <MemberDocumentVault /> : <VaultManager />}
    </div>
  );
}

function MemberDocumentVault() {
  const vault = useVaultDocuments();
  const tickets = vault.documentSlots.map((slot) => ({
    slot,
    document: vault.documents.find((document) => document.slot_key === slot.key)
      ?? vault.savedOffline.find((document) => document.slotKey === slot.key)
      ?? null,
  }));
  const ticketIds = new Set(tickets.map(({ document }) => document?.id));
  const otherDocuments = vault.displayedDocuments.filter((document) => !ticketIds.has(document.id));
  const total = vault.documentSlots.length;
  const allSaved = total > 0 && vault.cachedTicketCount === total;

  return (
    <div className="space-y-8">
      <Alert tone={allSaved ? "success" : "warning"} icon={allSaved ? CheckCircle2 : CloudOff}>
        {allSaved
          ? "Vos billets sont enregistrés sur cet appareil. Pour le mode avion, téléchargez-en aussi une copie dans vos fichiers."
          : `${vault.cachedTicketCount} billet${vault.cachedTicketCount === 1 ? "" : "s"} sur ${total} enregistré${vault.cachedTicketCount === 1 ? "" : "s"} sur cet appareil. Enregistrez chaque billet avant d'activer le mode avion.`}
      </Alert>
      {vault.offline && <Alert tone="warning" icon={WifiOff}>Pas de réseau pour l'instant : seuls les documents déjà enregistrés sur cet appareil s'affichent.</Alert>}
      {vault.offlineWarning && <Alert tone="warning">{vault.offlineWarning} Gardez aussi une copie dans les fichiers ou les photos de votre téléphone.</Alert>}
      {vault.error && <Alert tone="error">{vault.error}</Alert>}

      <section aria-label="Mes billets" className="grid gap-4 md:grid-cols-2">
        {tickets.map(({ slot, document }) => {
          const offline = Boolean(document) && vault.savedOffline.some((saved) => saved.id === document.id);
          const isImage = (document?.mime_type ?? document?.mimeType)?.startsWith("image/");
          return (
            <BoardingPass key={slot.key} slot={slot} document={document} offline={offline}>
              {document ? (
                <>
                  {!isImage && <p className="text-xs text-amber-100">Ce billet est un PDF : remplacez-le par une photo ou une capture d'écran.</p>}
                  <div className="flex flex-wrap gap-2">
                    {isImage && <Button type="button" icon={Eye} iconPosition="start" className="flex-1" disabled={vault.busy === document.id} onClick={() => void vault.handlePreview(document)}>Afficher</Button>}
                    <Button type="button" variant="secondary" icon={CloudDownload} iconPosition="start" className="flex-1" loading={vault.busy === document.id} onClick={() => void vault.handleDownload(document)}>{offline ? "Télécharger à nouveau" : "Garder une copie"}</Button>
                  </div>
                </>
              ) : <p className="text-sm text-muted">Ajoutez ce billet depuis « Ajouter un document ».</p>}
            </BoardingPass>
          );
        })}
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold text-fg">Autres documents du voyage</h2>
        {otherDocuments.length
          ? <VaultDocumentList documents={otherDocuments} savedOffline={vault.savedOffline} busy={vault.busy} onDownload={vault.handleDownload} onPreview={vault.handlePreview} />
          : <EmptyState icon={FileLock2} title="Aucun autre document." description="Réservations et billets des autres voyageurs apparaîtront ici." />}
      </section>

      <DocumentPreview preview={vault.preview} onClose={vault.closePreview} />
    </div>
  );
}
