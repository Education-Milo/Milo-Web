import React from "react";
import MiloHero3D, { type MiloHeroAct } from "@features/my-milo/components/MiloHero3D.component";
import { BOOK_MESH_NAME, READ_CLIP, READ_LOOP_CLIP } from "@features/my-milo/utils/miloModel";

/// Milo qui lit, dans l'en-tête de la page Cours : peu après l'arrivée sur la
/// page, un livre apparaît entre ses pattes et s'ouvre (clip "Read"), puis il
/// le feuillette sans fin, comme s'il cherchait le cours de l'élève (clip
/// "ReadLoop"). Il ne le referme jamais.
const READING: MiloHeroAct = {
	intro: READ_CLIP,
	loop: READ_LOOP_CLIP,
	prop: BOOK_MESH_NAME,
	/// (le livre a une échelle nulle des images 0 à 12 de "Read")
	propIn: 11 / 24,
};

const MiloReading3D: React.FC = () => <MiloHero3D act={READING} />;

export default MiloReading3D;
