import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useUserStore } from "@shared/store/user/user.store";
import { useAuthStore } from "@shared/store/auth/auth.store";
import { ROUTES } from "@shared/constants/routes";

const UnauthorizedPage: React.FC = () => {
	const navigate = useNavigate();
	const location = useLocation();
	const user = useUserStore((state) => state.user);
	const logout = useAuthStore((state) => state.logout);

	const disconnect = () => {
		logout().then(() => {
			navigate(ROUTES.LOGIN);
		});
	};

	const ROLE_LABEL: Record<string, string> = {
		Enfant: "Élève",
		Parent: "Parent",
		Prof: "Professeur",
		Admin: "Administrateur",
	};
	const ROLE_PLURAL: Record<string, string> = {
		Enfant: "élèves",
		Parent: "parents",
		Prof: "professeurs",
		Admin: "administrateurs",
	};

	// Rôles autorisés, transmis par ProtectedRoute au moment du refus
	const allowedRoles = (location.state as { allowedRoles?: string[] } | null)?.allowedRoles ?? [];
	const allowedLabels = allowedRoles.map((role) => ROLE_PLURAL[role]).filter(Boolean);
	const message = allowedLabels.length
		? `Cette page est réservée aux ${
				allowedLabels.length > 1
					? `${allowedLabels.slice(0, -1).join(", ")} et ${allowedLabels[allowedLabels.length - 1]}`
					: allowedLabels[0]
			}.`
		: "Vous n'avez pas l'autorisation d'accéder à cette page.";
	const label = ROLE_LABEL[user?.role ?? ""] ?? "Inconnu";
	const homeRoute = user?.role === "Parent" ? ROUTES.PARENT.DASHBOARD : ROUTES.HOME;

	return (
		<div
			style={{
				display: "flex",
				justifyContent: "center",
				alignItems: "center",
				minHeight: "100vh",
				backgroundColor: "var(--milo-creme)",
				padding: "1rem",
			}}
		>
			<div
				style={{
					maxWidth: "28rem",
					width: "100%",
					backgroundColor: "white",
					borderRadius: "1rem",
					boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
					padding: "2rem",
					textAlign: "center",
				}}
			>
				{/* Icône */}
				<div
					style={{
						display: "flex",
						justifyContent: "center",
						marginBottom: "1.5rem",
					}}
				>
					<div
						style={{
							backgroundColor: "var(--ko-bg)",
							borderRadius: "50%",
							padding: "1rem",
							display: "inline-flex",
						}}
					>
						<ShieldAlert size={48} color="var(--ko)" />
					</div>
				</div>

				{/* Titre */}
				<h1
					style={{
						fontSize: "1.5rem",
						fontWeight: "bold",
						color: "var(--milo-encre)",
						marginBottom: "0.5rem",
					}}
				>
					Accès refusé
				</h1>

				{/* Message */}
				<p
					style={{
						color: "var(--text-2)",
						marginBottom: "1.5rem",
						lineHeight: "1.5",
					}}
				>
					{message}
				</p>

				<div
					style={{
						backgroundColor: "var(--milo-creme)",
						borderRadius: "0.5rem",
						padding: "1rem",
						marginBottom: "1.5rem",
					}}
				>
					<p
						style={{
							fontSize: "0.9375rem",
							color: "var(--text-2)",
							margin: 0,
						}}
					>
						<strong>Votre rôle actuel :</strong> {label}
					</p>
				</div>

				{/* Boutons d'action */}
				<div
					style={{
						display: "flex",
						gap: "0.75rem",
						flexDirection: "column",
					}}
				>
					<button
						onClick={disconnect}
						style={{
							display: "flex",
							alignItems: "center",
							justifyContent: "center",
							gap: "0.5rem",
							backgroundColor: "var(--milo-orange)",
							color: "white",
							padding: "0.75rem 1.5rem",
							borderRadius: "0.5rem",
							border: "none",
							fontSize: "1rem",
							fontWeight: "500",
							cursor: "pointer",
							transition: "background-color 0.2s",
						}}
						onMouseEnter={(e) =>
							(e.currentTarget.style.backgroundColor = "var(--milo-relief)")
						}
						onMouseLeave={(e) =>
							(e.currentTarget.style.backgroundColor = "var(--milo-orange)")
						}
					>
						Se déconnecter et changer de compte
					</button>
					<button
						onClick={() => navigate(homeRoute, { replace: true })}
						style={{
							backgroundColor: "white",
							color: "var(--milo-encre)",
							padding: "0.75rem 1.5rem",
							borderRadius: "0.5rem",
							border: "2px solid var(--line)",
							fontSize: "1rem",
							fontWeight: "500",
							cursor: "pointer",
						}}
					>
						Retour à mon espace
					</button>
				</div>
			</div>
		</div>
	);
};

export default UnauthorizedPage;
