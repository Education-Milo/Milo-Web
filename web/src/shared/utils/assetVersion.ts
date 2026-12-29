/// Adresse d'un fichier de public/ avec l'empreinte de son contenu
/// (« /MiloV22.glb » → « /MiloV22.glb?v=3fa2c1d0 »), calculée par
/// vite.config.ts pour chaque .glb, chaque image de landing/milo et de
/// landing/ecrans, et le film de landing/film.
///
/// Ces fichiers sont mis en cache plusieurs jours par les navigateurs et
/// gardent le même nom d'un export à l'autre : sans empreinte, un navigateur
/// qui avait déjà chargé le site continuait d'afficher l'ancien Milo. Avec
/// elle, chaque nouvel export a une nouvelle adresse, téléchargée par tous.
export function versioned(path: string): string {
	const version = __ASSET_VERSIONS__[path];
	return version ? `${path}?v=${version}` : path;
}
