import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { resolve, join, relative, sep } from "path";
import { createHash } from "crypto";
import { readdirSync, readFileSync, statSync } from "fs";
import { seoPlugin } from "./tools/seo/prerender";

/// Empreinte du contenu de chaque modèle 3D de public/ (« /MiloV22.glb » →
/// « 3fa2c1d0 »), de chaque image de Milo (public/landing/milo) et du film de
/// l'école (public/landing/film), de chaque écran de l'app
/// (public/landing/ecrans), des décors dessinés dans Blender (public/ecole,
/// public/classement). Le site les charge à l'adresse
/// « /MiloV22.glb?v=3fa2c1d0 » (cf. versioned()) : ces fichiers sont mis en
/// cache 7 jours par les navigateurs (vercel.json) et gardent le même nom d'un
/// export à l'autre ; sans ça, un navigateur qui avait déjà chargé le site
/// gardait l'ancien Milo (sans les nouveaux habits) pendant des jours. Chaque
/// nouvel export change l'adresse.
function publicAssetVersions(dir = resolve(__dirname, "public"), root = dir): Record<string, string> {
	const out: Record<string, string> = {};
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		const url = "/" + relative(root, path).split(sep).join("/");
		if (statSync(path).isDirectory()) Object.assign(out, publicAssetVersions(path, root));
		else if (name.endsWith(".glb") || url.startsWith("/landing/milo/") || url.startsWith("/landing/film/") || url.startsWith("/landing/ecrans/") || url.startsWith("/ecole/") || url.startsWith("/classement/")) {
			out[url] = createHash("sha1").update(readFileSync(path)).digest("hex").slice(0, 10);
		}
	}
	return out;
}

/// API relayée par le serveur de dev. Surchargeable pour taper sur un back
/// local : VITE_DEV_API_TARGET=http://localhost:8000
const API_TARGET = process.env.VITE_DEV_API_TARGET ?? "https://api.milo-education.fr";

export default defineConfig(({ mode }) => {
const env = loadEnv(mode, process.cwd(), "VITE_");
return {
	define: {
		__ASSET_VERSIONS__: JSON.stringify(publicAssetVersions()),
	},
	plugins: [
		// Pages statiques, sitemap, llms.txt, vérification Search Console / Bing
		seoPlugin({
			googleVerification: env.VITE_GOOGLE_SITE_VERIFICATION,
			bingVerification: env.VITE_BING_SITE_VERIFICATION,
		}),
		// Plugins Vite
		react({
			babel: {
				plugins: [
					// Plugins Babel, passés au plugin React
					["@babel/plugin-proposal-decorators", { legacy: true }],
				],
			},
		}),
	],
	resolve: {
		alias: {
			"@api": resolve(__dirname, "src/api"),
			"@components": resolve(__dirname, "src/components"),
			"@features": resolve(__dirname, "src/features"),
			"@navigation": resolve(__dirname, "src/navigation"),
      "@shared": resolve(__dirname, "src/shared"),
			// '@fonts': resolve(__dirname, 'src/fonts'),
			// '@locales': resolve(__dirname, 'src/locales'),
			"@types": resolve(__dirname, "src/types"),
			"@styles": resolve(__dirname, "src/styles"),
			"@constants": resolve(__dirname, "src/constants"),
			// '@assets': resolve(__dirname, 'src/assets'),
			// '@utils': resolve(__dirname, 'src/utils'),
		},
	},
	server: {
		port: 3000,
		host: true,
		/**
		 * L'API de prod n'autorise en CORS que https://milo-education.fr et
		 * https://www.milo-education.fr : un front lancé sur http://localhost:3000
		 * voit ses requêtes bloquées au préflight. On passe donc par le serveur de
		 * dev, qui relaie /api vers l'API : côté navigateur tout est same-origin,
		 * il n'y a plus de CORS du tout. `ws: true` couvre les WebSockets des duels.
		 *
		 * Uniquement le serveur de dev : le build de prod n'est pas concerné, le
		 * front déployé appelle l'API directement depuis une origine autorisée.
		 */
		proxy: {
			"/api": {
				target: API_TARGET,
				changeOrigin: true,
				ws: true,
				rewrite: (path) => path.replace(/^\/api/, ""),
				// Le cookie de refresh est posé pour api.milo-education.fr :
				// sans ça le navigateur le rejette sur localhost
				cookieDomainRewrite: "",
			},
		},
	},
};
});
