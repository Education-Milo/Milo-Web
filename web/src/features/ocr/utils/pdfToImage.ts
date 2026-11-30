/// Le serveur n'accepte que des images (PNG, JPEG, WebP, GIF) : un PDF est
/// converti ici, dans le navigateur, avant d'être envoyé à Milo. Les
/// premières pages sont empilées dans une seule image JPEG.

/** Au-delà, l'image devient trop haute pour rester lisible une fois réduite */
const MAX_PAGES = 3;
/** Largeur cible d'une page : assez nette pour la lecture, assez légère pour l'envoi */
const TARGET_WIDTH = 1600;
const JPEG_QUALITY = 0.9;

export const isPdfFile = (file: File) =>
	file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

export async function pdfToImage(file: File): Promise<File> {
	// Chargé à la demande : pdf.js est lourd et ne sert qu'à l'import
	const pdfjs = await import("pdfjs-dist");
	const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
	pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

	const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
	try {
		const pageCount = Math.min(pdf.numPages, MAX_PAGES);
		const pages: HTMLCanvasElement[] = [];
		for (let n = 1; n <= pageCount; n++) {
			const page = await pdf.getPage(n);
			const base = page.getViewport({ scale: 1 });
			const viewport = page.getViewport({ scale: TARGET_WIDTH / base.width });
			const canvas = document.createElement("canvas");
			canvas.width = Math.ceil(viewport.width);
			canvas.height = Math.ceil(viewport.height);
			const context = canvas.getContext("2d");
			if (!context) throw new Error("Canvas indisponible");
			// Fond blanc : les zones transparentes deviendraient noires en JPEG
			context.fillStyle = "#ffffff";
			context.fillRect(0, 0, canvas.width, canvas.height);
			await page.render({ canvas, canvasContext: context, viewport }).promise;
			pages.push(canvas);
		}

		const width = Math.max(...pages.map((c) => c.width));
		const height = pages.reduce((sum, c) => sum + c.height, 0);
		const sheet = document.createElement("canvas");
		sheet.width = width;
		sheet.height = height;
		const ctx = sheet.getContext("2d");
		if (!ctx) throw new Error("Canvas indisponible");
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, width, height);
		let y = 0;
		for (const canvas of pages) {
			ctx.drawImage(canvas, 0, y);
			y += canvas.height;
		}

		const blob = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
		if (!blob) throw new Error("Conversion du PDF impossible");
		const name = file.name.replace(/\.pdf$/i, "") + ".jpg";
		return new File([blob], name, { type: "image/jpeg" });
	} finally {
		void pdf.destroy();
	}
}
