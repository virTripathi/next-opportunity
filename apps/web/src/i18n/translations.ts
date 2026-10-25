export type Language = 'en' | 'es' | 'de' | 'fr';

export interface Translations {
  // Navigation & General
  brandTitle: string;
  brandTagline: string;
  navRadar: string;
  navCV: string;
  navPreferences: string;
  themeToggleLight: string;
  themeToggleDark: string;
  styleAirbnb: string;
  styleShadcn: string;
  styleLabel: string;
  statusOnline: string;
  localFirstBadge: string;
  
  // Page 1: Radar / Job Discovery
  radarTitle: string;
  radarSubtitle: string;
  searchRolePlaceholder: string;
  searchLocationPlaceholder: string;
  searchWorkTypeAny: string;
  searchWorkTypeRemote: string;
  searchWorkTypeHybrid: string;
  searchWorkTypeOnsite: string;
  searchSalaryAny: string;
  searchButton: string;
  filterAll: string;
  filterTopMatches: string;
  filterRemoteOnly: string;
  filterExecutive: string;
  filterRecent: string;
  matchScoreLabel: string;
  whyFitTitle: string;
  keySkills: string;
  growthAreas: string;
  btnSaveJob: string;
  btnSaved: string;
  btnViewDetails: string;
  quickApply: string;
  postedAgo: string;

  // Page 2: CV & Career Intelligence
  cvTitle: string;
  cvSubtitle: string;
  cvUploadTitle: string;
  cvUploadDesc: string;
  btnUploadNew: string;
  btnLoadSample: string;
  overallScoreTitle: string;
  marketReadiness: string;
  strengthCardTitle: string;
  strengthCardDesc: string;
  salaryCardTitle: string;
  salaryCardDesc: string;
  skillsCardTitle: string;
  skillsCardDesc: string;
  improvementCardTitle: string;
  improvementCardDesc: string;
  btnGenerateTailored: string;
  btnExportReport: string;
  
  // Page 3: Preferences & Profile
  prefTitle: string;
  prefSubtitle: string;
  statusTitle: string;
  statusActive: string;
  statusActiveDesc: string;
  statusOpen: string;
  statusOpenDesc: string;
  statusPassive: string;
  statusPassiveDesc: string;
  workStyleTitle: string;
  compTitle: string;
  compBaseAnnual: string;
  industriesTitle: string;
  privacyTitle: string;
  privacyStealth: string;
  privacyStealthDesc: string;
  privacyLocalOnly: string;
  privacyLocalOnlyDesc: string;
  btnSavePreferences: string;
  savedJobsTab: string;
  noSavedJobs: string;

  // Modal / Detail view
  modalClose: string;
  modalApplyNow: string;
  modalRequirements: string;
  modalPerks: string;
  modalCompanyAbout: string;
  modalMatchAnalysis: string;
}

export const translations: Record<Language, Translations> = {
  en: {
    brandTitle: 'Next-Opportunity',
    brandTagline: 'Simple, direct career discovery for busy professionals',
    navRadar: 'Explore Opportunities',
    navCV: 'CV Intelligence',
    navPreferences: 'Career Profile',
    themeToggleLight: 'Light Mode',
    themeToggleDark: 'Dark Mode',
    styleAirbnb: 'Airbnb Flow',
    styleShadcn: 'Shadcn Minimal',
    styleLabel: 'Design Style',
    statusOnline: 'Live Radar',
    localFirstBadge: '100% Private & Local',

    radarTitle: 'Curated Opportunities',
    radarSubtitle: 'High-signal roles matched against your verified skills, zero spam.',
    searchRolePlaceholder: 'Desired role or title...',
    searchLocationPlaceholder: 'Location or Remote...',
    searchWorkTypeAny: 'Any Workplace',
    searchWorkTypeRemote: '100% Remote',
    searchWorkTypeHybrid: 'Hybrid',
    searchWorkTypeOnsite: 'On-site',
    searchSalaryAny: 'Any Compensation',
    searchButton: 'Find Roles',
    filterAll: 'All Matches',
    filterTopMatches: 'Top Picks (90%+)',
    filterRemoteOnly: 'Remote Only',
    filterExecutive: 'Lead & Director',
    filterRecent: 'New Today',
    matchScoreLabel: 'Match',
    whyFitTitle: 'Why this fits your profile',
    keySkills: 'Matched Competencies',
    growthAreas: 'Growth Gaps',
    btnSaveJob: 'Save',
    btnSaved: 'Saved',
    btnViewDetails: 'Review Details',
    quickApply: 'Apply in 1-Click',
    postedAgo: 'Posted',

    cvTitle: 'CV & Career Intelligence',
    cvSubtitle: 'Instant automated assessment of your market strengths and compensation potential.',
    cvUploadTitle: 'Resume / Executive Bio Analyzed',
    cvUploadDesc: 'Alex_Vance_Executive_Profile.pdf • Last synced 2 hours ago',
    btnUploadNew: 'Upload New CV',
    btnLoadSample: 'Load Sample CV',
    overallScoreTitle: 'Market Readiness Score',
    marketReadiness: 'Top 5% of comparable candidates in current market',
    strengthCardTitle: 'Core Value Drivers',
    strengthCardDesc: 'Proven career highlights identified by the AI matching engine',
    salaryCardTitle: 'Target Market Value',
    salaryCardDesc: 'Estimated base compensation based on your verified impact level',
    skillsCardTitle: 'Verified Core Skills',
    skillsCardDesc: 'High-demand competencies detected across your experience',
    improvementCardTitle: 'High-Impact Optimizations',
    improvementCardDesc: 'Targeted additions that will boost high-tier matches by +14%',
    btnGenerateTailored: 'Generate Tailored CV',
    btnExportReport: 'Download PDF Report',

    prefTitle: 'Career Preferences & Target Settings',
    prefSubtitle: 'Set your non-negotiables once. Let the engine filter out the noise.',
    statusTitle: 'Current Search Status',
    statusActive: 'Actively Looking',
    statusActiveDesc: 'Ready for interviews and fast conversations',
    statusOpen: 'Casually Open',
    statusOpenDesc: 'Open to exceptional offers that match all criteria',
    statusPassive: 'Passive / Satisfied',
    statusPassiveDesc: 'Only notify if dream leadership role opens up',
    workStyleTitle: 'Workplace Flexibility',
    compTitle: 'Minimum Expected Base Compensation',
    compBaseAnnual: 'Base Salary / Year',
    industriesTitle: 'Preferred Industries',
    privacyTitle: 'Privacy & Discreet Discovery',
    privacyStealth: 'Stealth Shield Mode',
    privacyStealthDesc: 'Hide your profile from your current employer and affiliated entities',
    privacyLocalOnly: 'Zero-Cloud Local Security',
    privacyLocalOnlyDesc: 'Resume & private data stored strictly on your local device',
    btnSavePreferences: 'Save Preferences',
    savedJobsTab: 'Saved Bookmarks',
    noSavedJobs: 'No saved jobs yet. Click the heart on any job card to save it here.',

    modalClose: 'Close',
    modalApplyNow: 'Proceed to Official Application',
    modalRequirements: 'Role Overview & Responsibilities',
    modalPerks: 'Compensation & Benefits',
    modalCompanyAbout: 'About the Organization',
    modalMatchAnalysis: 'AI Fit Breakdown',
  },

  es: {
    brandTitle: 'Next-Opportunity',
    brandTagline: 'Descubrimiento profesional directo para personas ocupadas',
    navRadar: 'Oportunidades',
    navCV: 'Inteligencia de CV',
    navPreferences: 'Perfil Profesional',
    themeToggleLight: 'Modo Claro',
    themeToggleDark: 'Modo Oscuro',
    styleAirbnb: 'Estilo Airbnb',
    styleShadcn: 'Shadcn Mínimo',
    styleLabel: 'Estilo Visual',
    statusOnline: 'Radar Activo',
    localFirstBadge: '100% Privado y Local',

    radarTitle: 'Oportunidades Seleccionadas',
    radarSubtitle: 'Puestos de alto impacto alineados con tu experiencia verificada.',
    searchRolePlaceholder: 'Puesto o especialidad...',
    searchLocationPlaceholder: 'Ubicación o Remoto...',
    searchWorkTypeAny: 'Cualquier Modalidad',
    searchWorkTypeRemote: '100% Remoto',
    searchWorkTypeHybrid: 'Híbrido',
    searchWorkTypeOnsite: 'Presencial',
    searchSalaryAny: 'Cualquier Salario',
    searchButton: 'Buscar Puestos',
    filterAll: 'Todas',
    filterTopMatches: 'Mejores (90%+)',
    filterRemoteOnly: 'Solo Remoto',
    filterExecutive: 'Liderazgo y Dirección',
    filterRecent: 'Nuevas Hoy',
    matchScoreLabel: 'Afinidad',
    whyFitTitle: 'Por qué encaja con tu perfil',
    keySkills: 'Competencias Coincidentes',
    growthAreas: 'Áreas de Crecimiento',
    btnSaveJob: 'Guardar',
    btnSaved: 'Guardado',
    btnViewDetails: 'Ver Detalles',
    quickApply: 'Postular en 1 Clic',
    postedAgo: 'Publicado',

    cvTitle: 'Inteligencia de CV y Carrera',
    cvSubtitle: 'Evaluación automática instantánea de tus fortalezas y valor de mercado.',
    cvUploadTitle: 'Currículum / Perfil Ejecutivo Analizado',
    cvUploadDesc: 'Alex_Vance_Perfil_Ejecutivo.pdf • Sincronizado hace 2 horas',
    btnUploadNew: 'Subir Nuevo CV',
    btnLoadSample: 'Cargar CV de Muestra',
    overallScoreTitle: 'Puntuación de Preparación de Mercado',
    marketReadiness: 'Top 5% de candidatos comparables en el mercado actual',
    strengthCardTitle: 'Pilares de Valor',
    strengthCardDesc: 'Logros destacados identificados por el motor de IA',
    salaryCardTitle: 'Valor de Mercado Estimado',
    salaryCardDesc: 'Compensación base estimada según tu nivel de impacto verificado',
    skillsCardTitle: 'Habilidades Verificadas',
    skillsCardDesc: 'Competencias de alta demanda detectadas en tu trayectoria',
    improvementCardTitle: 'Optimizaciones de Alto Impacto',
    improvementCardDesc: 'Mejoras clave que incrementarán tus afinidades en un +14%',
    btnGenerateTailored: 'Generar CV Personalizado',
    btnExportReport: 'Descargar Informe PDF',

    prefTitle: 'Preferencias y Criterios Laborales',
    prefSubtitle: 'Define tus requisitos una sola vez. Filtra el ruido innecesario.',
    statusTitle: 'Estado Actual de Búsqueda',
    statusActive: 'Buscando Activamente',
    statusActiveDesc: 'Disponible para entrevistas y contacto inmediato',
    statusOpen: 'Abierto a Ofertas',
    statusOpenDesc: 'Dispuesto a considerar oportunidades excepcionales',
    statusPassive: 'Satisfecho / Pasivo',
    statusPassiveDesc: 'Solo recibir alertas para puestos de liderazgo únicos',
    workStyleTitle: 'Flexibilidad de Trabajo',
    compTitle: 'Compensación Base Anual Mínima',
    compBaseAnnual: 'Salario Base / Año',
    industriesTitle: 'Sectores Preferidos',
    privacyTitle: 'Privacidad y Modo Discreto',
    privacyStealth: 'Modo Escudo Oculto',
    privacyStealthDesc: 'Oculta tu perfil de tu empleador actual y filiales',
    privacyLocalOnly: 'Seguridad Local sin Nube',
    privacyLocalOnlyDesc: 'Tus datos se guardan estrictamente en tu ordenador local',
    btnSavePreferences: 'Guardar Preferencias',
    savedJobsTab: 'Guardados',
    noSavedJobs: 'No hay ofertas guardadas. Pulsa el corazón para añadir una oferta.',

    modalClose: 'Cerrar',
    modalApplyNow: 'Ir a Postulación Oficial',
    modalRequirements: 'Descripción y Responsabilidades',
    modalPerks: 'Compensación y Beneficios',
    modalCompanyAbout: 'Sobre la Organización',
    modalMatchAnalysis: 'Análisis de Afinidad IA',
  },

  de: {
    brandTitle: 'Next-Opportunity',
    brandTagline: 'Einfache, direkte Karrierefindung für vielbeschäftigte Fachkräfte',
    navRadar: 'Chancen Entdecken',
    navCV: 'Lebenslauf-Analyse',
    navPreferences: 'Karriereprofil',
    themeToggleLight: 'Heller Modus',
    themeToggleDark: 'Dunkler Modus',
    styleAirbnb: 'Airbnb Flow',
    styleShadcn: 'Shadcn Minimal',
    styleLabel: 'Designstil',
    statusOnline: 'Live Radar',
    localFirstBadge: '100% Privat & Lokal',

    radarTitle: 'Kuratierte Karrieremöglichkeiten',
    radarSubtitle: 'Hochrelevante Positionen, perfekt abgestimmt auf Ihr Profil.',
    searchRolePlaceholder: 'Rolle oder Fachgebiet...',
    searchLocationPlaceholder: 'Ort oder Remote...',
    searchWorkTypeAny: 'Alle Arbeitsweisen',
    searchWorkTypeRemote: '100% Remote',
    searchWorkTypeHybrid: 'Hybrid',
    searchWorkTypeOnsite: 'Vor Ort',
    searchSalaryAny: 'Jedes Gehalt',
    searchButton: 'Positionen Finden',
    filterAll: 'Alle Treffer',
    filterTopMatches: 'Top Treffer (90%+)',
    filterRemoteOnly: 'Nur Remote',
    filterExecutive: 'Führungsebene',
    filterRecent: 'Heute Neu',
    matchScoreLabel: 'Passung',
    whyFitTitle: 'Warum diese Stelle zu Ihnen passt',
    keySkills: 'Passende Kompetenzen',
    growthAreas: 'Entwicklungspotenziale',
    btnSaveJob: 'Merken',
    btnSaved: 'Gemerkt',
    btnViewDetails: 'Details Prüfen',
    quickApply: '1-Klick Bewerbung',
    postedAgo: 'Veröffentlicht',

    cvTitle: 'Lebenslauf & Karriere-Intelligenz',
    cvSubtitle: 'Sofortige automatische Bewertung Ihrer Marktstärken und Gehaltsbandbreite.',
    cvUploadTitle: 'Analysierter Lebenslauf',
    cvUploadDesc: 'Alex_Vance_Executive_Profil.pdf • Zuletzt synchronisiert vor 2 Std.',
    btnUploadNew: 'Neuen CV Hochladen',
    btnLoadSample: 'Muster-CV Laden',
    overallScoreTitle: 'Marktreife-Index',
    marketReadiness: 'Top 5% vergleichbarer Kandidaten im aktuellen Markt',
    strengthCardTitle: 'Kernstärken',
    strengthCardDesc: 'Ausgewiesene Meilensteine, erkannt durch die KI-Matching-Engine',
    salaryCardTitle: 'Geschätzter Marktwert',
    salaryCardDesc: 'Erwartetes Basisgehalt basierend auf Ihrem Leistungsniveau',
    skillsCardTitle: 'Verifizierte Fähigkeiten',
    skillsCardDesc: 'Gefragte Kernkompetenzen aus Ihrem Werdegang',
    improvementCardTitle: 'Gezielte Optimierungen',
    improvementCardDesc: 'Spezifische Ergänzungen, die Spitzenmatches um +14% steigern',
    btnGenerateTailored: 'Passgenauen CV Erstellen',
    btnExportReport: 'PDF-Bericht Herunterladen',

    prefTitle: 'Karrierepräferenzen & Zielkriterien',
    prefSubtitle: 'Kriterien einmal festlegen und irrelevanten Lärm ausblenden.',
    statusTitle: 'Aktueller Suchstatus',
    statusActive: 'Aktiv auf der Suche',
    statusActiveDesc: 'Bereit für Gespräche und Vorstellungsrunden',
    statusOpen: 'Offen für Angebote',
    statusOpenDesc: 'Interessiert an herausragenden Positionen mit idealem Fit',
    statusPassive: 'Passiv / Zufrieden',
    statusPassiveDesc: 'Nur bei außergewöhnlichen Führungsrollen benachrichtigen',
    workStyleTitle: 'Arbeitsort-Flexibilität',
    compTitle: 'Mindest-Jahresbasisgehalt',
    compBaseAnnual: 'Grundgehalt / Jahr',
    industriesTitle: 'Bevorzugte Branchen',
    privacyTitle: 'Diskretion & Datenschutz',
    privacyStealth: 'Diskreter Schutzmodus',
    privacyStealthDesc: 'Profil vor aktuellem Arbeitgeber und Partnerfirmen verbergen',
    privacyLocalOnly: 'Lokale Datensicherheit',
    privacyLocalOnlyDesc: 'Ihre Dokumente verbleiben rein lokal auf Ihrem Computer',
    btnSavePreferences: 'Einstellungen Speichern',
    savedJobsTab: 'Gemerkt',
    noSavedJobs: 'Keine gemerkten Stellen. Klicken Sie auf das Herz, um Stellen zu speichern.',

    modalClose: 'Schließen',
    modalApplyNow: 'Zur offiziellen Bewerbung',
    modalRequirements: 'Aufgaben & Profil',
    modalPerks: 'Vergütung & Benefits',
    modalCompanyAbout: 'Über das Unternehmen',
    modalMatchAnalysis: 'Detaillierte Passungsanalyse',
  },

  fr: {
    brandTitle: 'Next-Opportunity',
    brandTagline: 'Découverte professionnelle directe pour cadres et spécialistes',
    navRadar: 'Opportunités',
    navCV: 'Intelligence CV',
    navPreferences: 'Profil & Objectifs',
    themeToggleLight: 'Mode Clair',
    themeToggleDark: 'Mode Sombre',
    styleAirbnb: 'Style Airbnb',
    styleShadcn: 'Shadcn Épuré',
    styleLabel: 'Style Visuel',
    statusOnline: 'Radar en direct',
    localFirstBadge: '100% Privé & Local',

    radarTitle: 'Opportunités Sélectionnées',
    radarSubtitle: 'Postes à haute valeur ajoutée alignés avec votre expertise éprouvée.',
    searchRolePlaceholder: 'Poste ou fonction visée...',
    searchLocationPlaceholder: 'Lieu ou Télétravail...',
    searchWorkTypeAny: 'Tous modes',
    searchWorkTypeRemote: '100% Télétravail',
    searchWorkTypeHybrid: 'Hybride',
    searchWorkTypeOnsite: 'Sur site',
    searchSalaryAny: 'Tout salaire',
    searchButton: 'Trouver',
    filterAll: 'Tous les postes',
    filterTopMatches: 'Top Matchs (90%+)',
    filterRemoteOnly: 'Télétravail seul',
    filterExecutive: 'Postes de Direction',
    filterRecent: 'Nouveautés du jour',
    matchScoreLabel: 'Adéquation',
    whyFitTitle: 'Pourquoi ce poste vous correspond',
    keySkills: 'Compétences Validées',
    growthAreas: 'Axes de Perfectionnement',
    btnSaveJob: 'Enregistrer',
    btnSaved: 'Enregistré',
    btnViewDetails: 'Voir Détails',
    quickApply: 'Candidater en 1 clic',
    postedAgo: 'Publié',

    cvTitle: 'Intelligence CV & Carrière',
    cvSubtitle: 'Évaluation instantanée de vos atouts et de votre potentiel salarial.',
    cvUploadTitle: 'Profil Exécutif Analysé',
    cvUploadDesc: 'Alex_Vance_Profil_Executif.pdf • Synchronisé il y a 2h',
    btnUploadNew: 'Importer un CV',
    btnLoadSample: 'Charger un CV Démo',
    overallScoreTitle: 'Indice d’Adéquation Marché',
    marketReadiness: 'Top 5% des profils comparables sur le marché actuel',
    strengthCardTitle: 'Piliers de Valeur',
    strengthCardDesc: 'Réalisations majeures identifiées par le moteur d’intelligence',
    salaryCardTitle: 'Valeur Marché Estimée',
    salaryCardDesc: 'Rémunération de base recommandée selon votre niveau d’impact',
    skillsCardTitle: 'Compétences Certifiées',
    skillsCardDesc: 'Savoir-faire à forte valeur détectés dans votre parcours',
    improvementCardTitle: 'Optimisations Stratégiques',
    improvementCardDesc: 'Ajustements ciblés pour accroître vos correspondances de +14%',
    btnGenerateTailored: 'Générer un CV Sur Mesure',
    btnExportReport: 'Télécharger le Rapport PDF',

    prefTitle: 'Préférences & Critères Professionnels',
    prefSubtitle: 'Définissez vos incontournables et éliminez les offres superflues.',
    statusTitle: 'Statut de Disponibilité',
    statusActive: 'En Recherche Active',
    statusActiveDesc: 'Disponible immédiatement pour échanger',
    statusOpen: 'À l’Écoute du Marché',
    statusOpenDesc: 'Ouvert aux opportunités exceptionnelles',
    statusPassive: 'En Poste / Satisfait',
    statusPassiveDesc: 'Alerter uniquement en cas d’opportunité majeure',
    workStyleTitle: 'Mode d’Organisation',
    compTitle: 'Rémunération Annuelle Brute Minimale',
    compBaseAnnual: 'Salaire Fixe / An',
    industriesTitle: 'Secteurs de Prédilection',
    privacyTitle: 'Confidentialité & Discrétion',
    privacyStealth: 'Bouclier de Discrétion',
    privacyStealthDesc: 'Masquer votre visibilité auprès de votre employeur actuel',
    privacyLocalOnly: 'Sécurité Locale sans Cloud',
    privacyLocalOnlyDesc: 'Vos données restent strictement sur votre machine',
    btnSavePreferences: 'Enregistrer les Critères',
    savedJobsTab: 'Favoris',
    noSavedJobs: 'Aucun favori enregistré. Cliquez sur le cœur pour sauvegarder un poste.',

    modalClose: 'Fermer',
    modalApplyNow: 'Postuler Directement',
    modalRequirements: 'Missions & Responsabilités',
    modalPerks: 'Rémunération & Avantages',
    modalCompanyAbout: 'À propos de l’Organisation',
    modalMatchAnalysis: 'Analyse d’Adéquation IA',
  },
};
