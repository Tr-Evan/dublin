import Modal from "./Modal";

/** Panneau latéral sur grand écran, feuille montant du bas sur mobile. */
export default function Drawer(props) {
  return <Modal size="md" {...props} placement="side" />;
}
