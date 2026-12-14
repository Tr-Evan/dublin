import { BookHeart, Compass, FileLock2, Home, ListChecks, Martini, Camera, MapPin, QrCode, Settings2, Users, Utensils, Wallet } from "lucide-react";
import { canContribute } from "../../utils/roles";

const everyone = () => true;
const organiser = (role) => role === "admin";

// Source unique : dock, menu « Plus » et recherche rapide lisent cette liste.
// `group` : dock = entrée principale · more = menu « Plus » · search = recherche seulement.
const destinations = [
  { key: "overview", group: "dock", path: "", label: "Aperçu", title: "Aperçu du voyage", description: "Compte à rebours et météo", icon: Home, visible: everyone, keywords: "accueil tableau de bord" },
  { key: "explorer", group: "dock", path: "explorer", label: "Explorer", title: "Explorer & Programme", description: "Lieux, restos, sorties et planning", icon: Compass, visible: everyone, also: ["programme", "visites", "food", "pubs"], keywords: "lieux programme planning adresses" },
  { key: "carnet", group: "dock", path: "family", label: "Carnet & Proches", shortLabel: "Carnet", title: "Carnet & Proches", description: "Journal de bord et position en direct", icon: Users, visible: everyone, also: ["map"], keywords: "famille journal souvenirs photos gps carte position" },
  { key: "budget", group: "dock", path: "budget", label: "Budget", title: "Budget partagé", description: "Dépenses et remboursements", icon: Wallet, visible: canContribute, keywords: "dépenses comptes argent" },
  { key: "documents", group: "more", path: "documents", label: "Coffre-fort billets", title: "Coffre-fort billets", description: "Billets et réservations, même sans réseau", icon: FileLock2, visible: canContribute, keywords: "documents réservations avion" },
  { key: "checklist", group: "more", path: "checklist", label: "Checklist départ", title: "Checklist départ", description: "Ce qu'il faut acheter et emporter", icon: ListChecks, visible: everyone, keywords: "valise préparatifs" },
  { key: "share", group: "more", path: "share", label: "Membres & invitations", title: "Gérer les accès", description: "Demandes des proches, membres et liens", icon: QrCode, visible: organiser, keywords: "partager inviter qr membres demandes proches retirer accepter" },
  { key: "settings", group: "more", path: "admin", label: "Paramètres du voyage", title: "Paramètres du voyage", description: "Titre, dates, couleur, suppression", icon: Settings2, visible: organiser, keywords: "admin administration modifier supprimer thème" },
  { key: "map", group: "search", path: "map", label: "Position en direct", title: "Carte & Position en direct", description: "Où sont les voyageurs en ce moment", icon: MapPin, visible: everyone, keywords: "gps carte localisation carnet proches" },
  { key: "visites", group: "search", path: "visites", label: "Visites", title: "Visites", description: "Culture et découvertes", icon: Camera, visible: everyone, keywords: "musées" },
  { key: "food", group: "search", path: "food", label: "Tables", title: "Tables", description: "Restaurants et cafés", icon: Utensils, visible: everyone, keywords: "restaurants food manger" },
  { key: "pubs", group: "search", path: "pubs", label: "Sorties", title: "Sorties", description: "Adresses du soir", icon: Martini, visible: everyone, keywords: "pubs bars soir" },
];

/**
 * Vue épurée d'un proche (`relative`) : uniquement le carnet de bord et la carte en direct,
 * tous deux dans le dock (pas de menu « Plus »). Miroir des routes autorisées dans `App.jsx`.
 */
const relativeDestinations = [
  { key: "carnet", group: "dock", path: "family", label: "Carnet de bord", shortLabel: "Carnet", title: "Carnet de bord", description: "Récits et photos publiés par les voyageurs", icon: BookHeart, keywords: "journal souvenirs photos récits" },
  { key: "map", group: "dock", path: "map", label: "Carte en direct", shortLabel: "Carte", title: "Carte en direct", description: "Où sont les voyageurs en ce moment", icon: MapPin, keywords: "gps carte localisation position" },
];

export const RELATIVE_PATHS = relativeDestinations.map(({ path }) => path);

export function getTripDestinations(tripId, role) {
  const base = `/trip/${tripId}`;
  if (role === "relative") {
    return relativeDestinations.map((destination) => {
      const to = `${base}/${destination.path}`;
      return { ...destination, to, isActive: (pathname) => pathname.replace(/\/+$/, "") === to };
    });
  }
  return destinations
    .filter((destination) => destination.visible(role))
    .map((destination) => {
      const to = destination.path ? `${base}/${destination.path}` : base;
      const paths = [to, ...(destination.also ?? []).map((path) => `${base}/${path}`)];
      return { ...destination, to, isActive: (pathname) => paths.includes(pathname.replace(/\/+$/, "")) };
    });
}
