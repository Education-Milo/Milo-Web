/// Matière de la neige posée (toit, arbres, buissons, bonhomme de neige) :
/// partagée par l'accueil et le podium du classement, pour une neige identique.

export const SNOW_WHITE = "#F6F9FD";
/// Un soupçon de lumière propre : la neige reste blanche à l'ombre (sous le
/// bord du toit, au pied des buissons) au lieu de virer au gris
export const SNOW_GLOW = { emissive: "#DCE6F4", emissiveIntensity: 0.16 } as const;
