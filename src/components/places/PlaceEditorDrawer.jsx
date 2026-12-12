import { useState } from "react";
import PlaceEditorForm from "../admin/PlaceEditorForm";
import Drawer from "../ui/Drawer";
import useTripCategories from "../../hooks/useTripCategories";

/** Formulaire d'adresse en tiroir. `kind` est la rubrique proposée ; `onSave` reçoit celle choisie. */
export default function PlaceEditorDrawer({ open, place, kind, onSave, onClose }) {
  const [saving, setSaving] = useState(false);
  const categories = useTripCategories(open);

  async function submit(values, images) {
    setSaving(true);
    try {
      await onSave(values, images, values.kind);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      title={place ? "Modifier l'adresse" : "Ajouter une adresse"}
      dismissible={!saving}
      closeOnBackdrop={false}
    >
      <PlaceEditorForm key={place?.id ?? "new"} place={place} defaultKind={kind} categories={categories} onSave={submit} />
    </Drawer>
  );
}
