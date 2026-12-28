# Feature `landing`

Pages publiques : la Vitrine (`/`), la FAQ (`/faq`) et le Contact (`/contact`).
Les trois pages suivent la charte graphique Milo (`brand/`) : orange dominant, crème en
secondaire, vert Forêt en accent ponctuel uniquement, titres en Luckiest Guy,
texte en Fredoka, visuels en 3D.

## Structure

```txt
landing/
	pages/                 # Vitrine, FAQ, Contact (entrées de route)
	components/            # une section = un dossier (composant + CSS)
		Navbar/              # navbar à vague, partagée par les 3 pages
		Footer/              # footer partagé par les 3 pages
		Hero/                # hero + scène 3D (Milo, jouets, fusée) en React Three Fiber
		Manifesto/           # positionnement, épinglé au scroll
		Film/                # « Pour les enfants » : le film de l'école de Milo, en plein écran (en carte sur téléphone)
		Bands/               # bandes défilantes pilotées par la vitesse de scroll
		ParentsStack/        # fonctionnalités parents en cartes empilées
		FaqPreview/          # aperçu de la FAQ
		Pricing/             # formules d'abonnement
		FinalCta/            # appel à l'action final
		SubPage/             # gabarit + en-tête (PageHero) des pages FAQ et Contact
	ui/                    # petites briques réutilisables (Emoji3D, FaqItem)
	data/landing.data.ts   # tout le contenu éditorial (textes, prix, FAQ, sujets de contact)
	hooks/useSmoothScroll  # Lenis synchronisé avec GSAP ScrollTrigger
	lib/                   # GSAP (plugins), scroll fluide, sections jouées au premier scroll, état partagé du hero
	styles/                # tokens et briques communes (landing.css), mise en page
```

## Technologies

- **GSAP** + **ScrollTrigger** + **SplitText** via `@gsap/react` (`useGSAP`) :
  animations au scroll, sections épinglées, titres révélés lettre par lettre.
  Toujours importer depuis `lib/gsap.ts` (plugins enregistrés une seule fois).
- **Lenis** : défilement fluide, piloté par le ticker GSAP.
- **React Three Fiber** + **Drei** : Milo (`MiloV11.glb`, utilitaires de
  `features/my-milo/utils/miloModel.ts`) et les jouets 3D du hero.
- **Framer Motion** : menu mobile de la navbar.
- **Charte globale** : couleurs de marque, polices (Google Fonts dans
  `index.html`) et focus viennent de `shared/styles/brand.css` ; les tokens
  `--lp-*` s'y réfèrent et n'ajoutent que les nuances propres à la landing.

## Conventions

- Toutes les classes CSS sont préfixées `lp-` (le CSS du projet est global).
- Les tokens (`--lp-*`) sont posés sur la classe `.lp`, présente sur la page,
  la navbar et le footer.
- FAQ et Contact passent par `SubPage` (barre de progression, scroll fluide,
  navbar, footer, panneau clair) et `PageHero` (décor du hero de la Vitrine) :
  une nouvelle page secondaire n'a qu'à fournir son en-tête et son contenu.
- Les sections épinglées (Hero, Manifesto) doivent rester dans cet
  ordre dans la page : leurs ScrollTrigger sont créés dans l'ordre du DOM.
- Le décollage du Hero et le Manifeste ne sont pas liés à la molette : le
  premier scroll dans la section joue toute l'animation (scroll bloqué le temps
  qu'elle se joue), et la remonter la rejoue à l'envers (`lib/autoPlayPin.ts`).
  Un défilement par lien (navbar, ancre) les traverse sans blocage.
- Le film (`public/landing/film/`) ne se charge qu'au premier défilement, jamais
  à l'ouverture de la page, et s'arrête hors de l'écran. Il existe en deux
  cadrages (large ; carré pour les téléphones et tablettes à la verticale) et
  deux formats (AV1, sinon H.264). Les débuts de chapitres (`FILM_CHAPTERS`)
  suivent le montage : à changer en même temps que la vidéo.
- Les épinglages ne s'activent qu'au-dessus de 961 × 700 px
  (`MEDIA_DESKTOP_PIN`) ; en dessous, les sections défilent normalement.
- `prefers-reduced-motion` est respecté : pas de Lenis ni d'animation au scroll.

## Crédits

Les icônes de `public/landing/emoji/` proviennent de
[Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (Microsoft,
licence MIT), version 3D, converties en WebP.
