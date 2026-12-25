import React from "react";
import MiloHero3D, { type MiloHeroAct, type MiloHeroDance } from "@features/my-milo/components/MiloHero3D.component";
import { CHOOSE_DOC_CLIP, CHOOSE_DOC_LOOP_CLIP, SHEETS_MESH_NAME } from "@features/my-milo/utils/miloModel";

/// Milo qui cherche quel document importer, dans l'en-tête de la page
/// Documents : peu après l'arrivée sur la page, trois feuilles (un cours, un
/// bulletin, un exercice) apparaissent entre ses pattes (clip "ChooseDoc"),
/// puis il en tend une, se ravise, passe à la suivante… sans jamais se décider
/// (clip "ChooseDocLoop").
const CHOOSING: MiloHeroAct = {
	intro: CHOOSE_DOC_CLIP,
	loop: CHOOSE_DOC_LOOP_CLIP,
	prop: SHEETS_MESH_NAME,
	/// (les feuilles ont une échelle nulle des images 0 à 9 de "ChooseDoc")
	propIn: 8.5 / 24,
};

interface MiloChoosing3DProps {
	/// Danse à jouer une fois : il range ses feuilles, puis les ressort
	dance: MiloHeroDance | null;
}

const MiloChoosing3D: React.FC<MiloChoosing3DProps> = ({ dance }) => <MiloHero3D act={CHOOSING} dance={dance} />;

export default MiloChoosing3D;
