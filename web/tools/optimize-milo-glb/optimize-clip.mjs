// Un clip de Milo dans son propre fichier (sans maillage), pour les animations
// qui ne servent qu'à une page : l'entrée en classe (tools/milo-blender/class_entrance.py).
//
// Usage, depuis ce dossier :
//   node optimize-clip.mjs <export Blender>.glb ../../public/MiloV22.glb ../../public/classroom/entree.glb
//
// Ne garde que les pistes des os présents dans le modèle du site (three.js relie
// une piste à son os par le nom), sans celles qui restent à la pose de repos ni
// celles des objets d'autres animations (cadeau, livre, trophée, feuilles), puis compresse
// comme optimize.mjs (meshopt).
import fs from "node:fs";
import { NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const [input, model, output] = process.argv.slice(2);
if (!input || !model || !output) {
	console.error("Usage : node optimize-clip.mjs <export Blender>.glb <modèle du site>.glb <sortie>.glb");
	process.exit(1);
}

/// Écart maximal (par composante) pour qu'une piste soit jugée égale au repos
const REST_TOLERANCE = 1e-5;
/// Os des objets que Milo sort dans ses émotes
const PROPS = /^(cadeau|livre|trophee|feuille)_/;

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

/// Os du modèle du site, avec leur pose de repos
const site = new Map();
for (const node of (await io.read(model)).getRoot().listNodes()) if (!node.getMesh()) site.set(node.getName(), node);

const document = await io.read(input);
const root = document.getRoot();
const restOf = (node, path) =>
	path === "translation" ? node.getTranslation() : path === "rotation" ? node.getRotation() : node.getScale();
const atRest = (out, rest, rotation) => {
	const value = [];
	for (let i = 0; i < out.getCount(); i++) {
		out.getElement(i, value);
		const sign = rotation && value.reduce((sum, v, k) => sum + v * rest[k], 0) < 0 ? -1 : 1;
		if (value.some((v, k) => Math.abs(sign * v - rest[k]) > REST_TOLERANCE)) return false;
	}
	return true;
};

let kept = 0;
let unknown = 0;
let still = 0;
const animated = new Set();
for (const animation of root.listAnimations()) {
	for (const channel of animation.listChannels()) {
		const node = channel.getTargetNode();
		const path = channel.getTargetPath();
		const bone = node && !PROPS.test(node.getName()) && site.get(node.getName());
		const rest = bone && restOf(bone, path);
		if (!bone) unknown++;
		else if (atRest(channel.getSampler().getOutput(), rest, path === "rotation")) still++;
		else {
			kept++;
			animated.add(node);
			continue;
		}
		const sampler = channel.getSampler();
		channel.dispose();
		sampler.dispose();
	}
}

/// Les os animés seuls, à plat : leur hiérarchie est celle du modèle du site
const scene = root.listScenes()[0];
for (const node of root.listNodes()) if (!animated.has(node)) node.dispose();
for (const node of animated) scene.addChild(node);
for (const skin of root.listSkins()) skin.dispose();

await document.transform(
	dedup({ propertyTypes: [PropertyType.ACCESSOR] }),
	prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.ANIMATION_SAMPLER], keepLeaves: true, keepExtras: false }),
);
document
	.createExtension(EXTMeshoptCompression)
	.setRequired(true)
	.setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(output, document);

const seconds = Math.max(...root.listAnimations().flatMap((a) => a.listSamplers().map((s) => s.getInput().getMax([])[0])));
console.log(
	`${output} : ${root.listAnimations().map((a) => a.getName()).join(", ")}, ${seconds.toFixed(2)} s, ` +
		`${kept} pistes (retirées : ${still} au repos, ${unknown} sans effet sur le site), ${(fs.statSync(output).size / 1000).toFixed(0)} Ko`,
);
