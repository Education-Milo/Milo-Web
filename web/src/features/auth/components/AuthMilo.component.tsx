import React from "react";
import { motion } from "framer-motion";
import { versioned } from "@shared/utils/assetVersion";
import "@features/auth/styles/AuthMilo.css";

interface AuthMiloProps {
	/** La pose : public/landing/milo/milo-<pose>.webp */
	pose: "login" | "eleve" | "parent" | "oubli";
}

/** Milo, à gauche de la carte (image décorative). À placer dans un .auth-stage, avec la carte */
export const AuthMilo: React.FC<AuthMiloProps> = ({ pose }) => (
	<motion.div
		className="auth-milo"
		aria-hidden="true"
		initial={{ opacity: 0, x: -40 }}
		animate={{ opacity: 1, x: 0 }}
		transition={{ type: "spring", stiffness: 90, damping: 16, delay: 0.15 }}
	>
		{/* lazy : rien à télécharger là où Milo est masqué (téléphone) */}
		<img src={versioned(`/landing/milo/milo-${pose}.webp`)} alt="" className="auth-milo-img" loading="lazy" draggable={false} />
		<span className="auth-milo-shadow" />
	</motion.div>
);
