/**
 * HSE keyword taxonomy used by the deterministic matching engine and the
 * LinkedIn post parser. Every concept has a stable id, a display label and
 * the phrases that count as a mention. Phrases are matched case-insensitively
 * on word boundaries.
 */

export type ConceptCategory = "technical" | "responsibility";

export interface Concept {
  id: string;
  label: string;
  category: ConceptCategory;
  terms: string[];
}

export const SKILL_CONCEPTS: Concept[] = [
  // Technical competencies
  { id: "ptw", label: "Permit-to-work", category: "technical", terms: ["permit to work", "permit-to-work", "ptw", "work permit system", "work permits"] },
  { id: "wah", label: "Working at height", category: "technical", terms: ["working at height", "work at height", "fall protection", "scaffold", "scaffolding"] },
  { id: "hot_work", label: "Hot work", category: "technical", terms: ["hot work", "hot-work", "welding safety"] },
  { id: "electrical", label: "Electrical safety", category: "technical", terms: ["electrical safety", "loto", "lockout tagout", "lock out tag out", "lock-out/tag-out", "isolation"] },
  { id: "confined_space", label: "Confined space", category: "technical", terms: ["confined space", "confined spaces", "confined-space"] },
  { id: "lifting", label: "Lifting operations", category: "technical", terms: ["lifting operations", "lifting plan", "crane safety", "rigging"] },
  { id: "risk_assessment", label: "Risk assessment", category: "technical", terms: ["risk assessment", "risk assessments", "hira", "hazard identification", "jsa", "job safety analysis", "jha", "hazid", "hazop"] },
  { id: "rca_capa", label: "Root cause analysis / CAPA", category: "technical", terms: ["root cause analysis", "rca", "capa", "corrective and preventive", "corrective action"] },
  { id: "ims", label: "HSE management systems", category: "technical", terms: ["hse management system", "management system", "ims", "integrated management system", "hsems", "ehs management"] },
  { id: "iso45001", label: "ISO 45001", category: "technical", terms: ["iso 45001", "iso45001", "ohsas 18001"] },
  { id: "iso14001", label: "ISO 14001", category: "technical", terms: ["iso 14001", "iso14001", "ems", "environmental management system"] },
  { id: "iso9001", label: "ISO 9001", category: "technical", terms: ["iso 9001", "iso9001", "quality management system"] },
  { id: "ifc", label: "IFC Performance Standards / E&S documentation", category: "technical", terms: ["ifc", "ifc performance standards", "equator principles", "esms", "environmental and social", "e&s", "esia", "esmp", "lender"] },
  { id: "env_monitoring", label: "Environmental monitoring", category: "technical", terms: ["environmental monitoring", "air quality", "noise monitoring", "water quality", "emissions monitoring", "waste management", "environmental sampling"] },
  { id: "biodiversity", label: "Biodiversity monitoring", category: "technical", terms: ["biodiversity", "bird and bat", "bird & bat", "ecological", "ecology", "wildlife"] },
  { id: "regulatory", label: "Regulatory compliance", category: "technical", terms: ["regulatory compliance", "legal compliance", "compliance", "environmental compliance", "statutory", "regulatory reporting"] },
  { id: "sepa_nepra", label: "SEPA / NEPRA reporting", category: "technical", terms: ["sepa", "nepra", "pak-epa", "pakistan epa"] },
  { id: "esg", label: "ESG / sustainability reporting", category: "technical", terms: ["esg", "sustainability reporting", "gri", "carbon footprint", "ghg", "greenhouse gas", "decarbonisation", "decarbonization", "sustainability"] },
  { id: "fire_safety", label: "Fire safety / emergency response", category: "technical", terms: ["fire safety", "fire fighting", "firefighting", "emergency response", "emergency preparedness", "evacuation drill", "mock drill", "emergency drill"] },
  { id: "occ_health", label: "Occupational health", category: "technical", terms: ["occupational health", "industrial hygiene", "ergonomics", "health surveillance", "first aid"] },
  { id: "ppe", label: "PPE management", category: "technical", terms: ["ppe", "personal protective equipment"] },
  { id: "construction_safety", label: "Construction site safety", category: "technical", terms: ["construction safety", "site safety", "excavation", "civil works"] },
  // Responsibilities
  { id: "inspections", label: "HSE inspections", category: "responsibility", terms: ["inspection", "inspections", "site inspection", "site inspections", "safety walk", "walkdown", "walkthrough"] },
  { id: "audits", label: "HSE audits", category: "responsibility", terms: ["audit", "audits", "auditing", "internal audit", "compliance audit"] },
  { id: "toolbox", label: "Toolbox talks / HSE training", category: "responsibility", terms: ["toolbox talk", "toolbox talks", "tbt", "safety induction", "inductions", "hse training", "safety training", "awareness sessions"] },
  { id: "incident", label: "Incident reporting & investigation", category: "responsibility", terms: ["incident investigation", "incident reporting", "accident investigation", "near miss", "near-miss", "incident management", "investigate incidents"] },
  { id: "reporting", label: "HSE reporting & statistics", category: "responsibility", terms: ["hse reports", "hse reporting", "safety statistics", "kpi", "kpis", "monthly report", "lagging indicators", "leading indicators", "ltifr", "trir"] },
  { id: "contractor", label: "Contractor HSE management", category: "responsibility", terms: ["contractor management", "subcontractor", "sub-contractor", "contractor safety", "contractors"] },
  { id: "hse_plans", label: "HSE plans & procedures", category: "responsibility", terms: ["hse plan", "safety plan", "method statement", "procedures", "sop", "sops", "work instructions"] },
  { id: "stakeholder", label: "Client / lender / stakeholder liaison", category: "responsibility", terms: ["client", "stakeholder", "lenders", "community", "grievance", "consultant liaison"] },
];

export interface CertificationConcept {
  id: string;
  label: string;
  terms: string[];
  /** Ids of other certifications that satisfy this one when "or equivalent" is allowed. */
  equivalents?: string[];
}

export const CERTIFICATIONS: CertificationConcept[] = [
  { id: "nebosh_igc", label: "NEBOSH International General Certificate (IGC)", terms: ["nebosh igc", "nebosh international general certificate", "nebosh general certificate", "nebosh certificate", "nebosh ngc", "nebosh"], equivalents: ["nebosh_diploma"] },
  { id: "nebosh_diploma", label: "NEBOSH Diploma", terms: ["nebosh diploma", "nebosh idip", "nebosh international diploma", "nebosh national diploma"] },
  { id: "nebosh_env", label: "NEBOSH Environmental Certificate", terms: ["nebosh environmental", "nebosh enviromental", "nebosh environmental management certificate"] },
  { id: "iosh_ms", label: "IOSH Managing Safely", terms: ["iosh managing safely", "iosh ms", "iosh certificate"] },
  { id: "iosh_membership", label: "IOSH membership (Tech/Grad/CMIOSH)", terms: ["cmiosh", "grad iosh", "graduate iosh", "tech iosh", "techiosh", "chartered member of iosh", "iosh membership", "member of iosh"] },
  { id: "osha", label: "OSHA 30/48-hour", terms: ["osha 30", "osha30", "osha 48", "osha 10", "osha certification", "osha certified", "osha"] },
  { id: "iso45001_la", label: "ISO 45001 Lead Auditor", terms: ["iso 45001 lead auditor", "45001 lead auditor", "ohsms lead auditor"] },
  { id: "iso14001_la", label: "ISO 14001 Lead Auditor", terms: ["iso 14001 lead auditor", "14001 lead auditor", "ems lead auditor"] },
  { id: "iso9001_la", label: "ISO 9001 Lead Auditor", terms: ["iso 9001 lead auditor", "9001 lead auditor", "qms lead auditor"] },
  { id: "lead_auditor", label: "Lead Auditor (unspecified standard)", terms: ["lead auditor"] },
  { id: "csp", label: "CSP (BCSP)", terms: ["csp", "certified safety professional"] },
  { id: "aramco", label: "Saudi Aramco safety approval", terms: ["aramco approved", "aramco approval", "aramco certified", "saudi aramco approved"] },
  { id: "adnoc", label: "ADNOC / OSHAD approval", terms: ["adnoc approved", "oshad", "oshad registered", "oshad approval"] },
  { id: "first_aid", label: "First aid certificate", terms: ["first aid certificate", "first aid certified", "efr", "emergency first response"] },
  { id: "pmp", label: "PMP", terms: ["pmp"] },
  { id: "gwo", label: "GWO Basic Safety Training", terms: ["gwo", "global wind organisation", "global wind organization"] },
];

/** Job-title families used for title relevance. */
export const TITLE_FAMILIES: { id: string; label: string; terms: string[]; weight: number }[] = [
  { id: "hse_core", label: "HSE / EHS / Safety", weight: 1, terms: ["hse", "ehs", "hsse", "qhse", "sheq", "hseq", "safety", "occupational health", "ohs", "osh"] },
  { id: "environment", label: "Environmental", weight: 1, terms: ["environmental", "environment", "ecologist", "ems"] },
  { id: "sustainability", label: "Sustainability / ESG", weight: 0.9, terms: ["sustainability", "esg", "climate", "carbon"] },
  { id: "compliance", label: "Compliance / IMS / ISO", weight: 0.8, terms: ["compliance", "ims", "iso coordinator", "iso", "management system", "auditor"] },
];

export const SENIORITY_TERMS = {
  tooSenior: ["director", "head of", "vice president", "vp ", "general manager", "chief", "principal", "senior manager", "hse manager", "ehs manager", "safety manager", "environmental manager"],
  tooJunior: ["intern", "internship", "trainee", "apprentice"],
};

/** Industry relevance buckets (points out of 10). */
export const INDUSTRY_BUCKETS: { label: string; points: number; terms: string[] }[] = [
  { label: "Renewable energy", points: 10, terms: ["wind farm", "wind energy", "wind power", "wind turbine", "renewable", "renewables", "solar", "photovoltaic", "pv plant", "bess", "battery energy storage", "green hydrogen", "hydropower", "ipp"] },
  { label: "Power, utilities & EPC", points: 8, terms: ["power plant", "power station", "substation", "transmission", "utilities", "utility", "epc", "energy", "grid"] },
  { label: "Construction & infrastructure", points: 7, terms: ["construction", "infrastructure", "megaproject", "giga project", "giga-project", "neom", "red sea global", "contractor", "civil", "building"] },
  { label: "Oil, gas & petrochemicals", points: 6, terms: ["oil and gas", "oil & gas", "petrochemical", "refinery", "upstream", "downstream", "lng", "offshore"] },
  { label: "Consultancy & environmental services", points: 7, terms: ["consultancy", "consulting", "environmental services", "advisory"] },
  { label: "Manufacturing & industrial", points: 5, terms: ["manufacturing", "factory", "plant", "industrial", "warehouse", "logistics", "fmcg", "mining", "cement", "steel"] },
];

/**
 * Country priority list from the brief. Points out of 10 for the location
 * component. Countries not listed score 6 (still searched, never excluded).
 */
export const COUNTRY_PRIORITY: { country: string; region: string; points: number; aliases: string[]; cities: string[] }[] = [
  { country: "Saudi Arabia", region: "GCC", points: 10, aliases: ["saudi arabia", "ksa", "saudi", "kingdom of saudi arabia"], cities: ["riyadh", "jeddah", "dammam", "khobar", "al khobar", "jubail", "yanbu", "neom", "tabuk", "mecca", "makkah", "medina", "madinah", "abha", "dhahran", "ras tanura", "jazan", "qassim", "red sea"] },
  { country: "United Arab Emirates", region: "GCC", points: 10, aliases: ["united arab emirates", "uae", "emirates"], cities: ["dubai", "abu dhabi", "sharjah", "ajman", "ras al khaimah", "fujairah", "al ain", "ruwais", "jebel ali"] },
  { country: "Qatar", region: "GCC", points: 10, aliases: ["qatar"], cities: ["doha", "lusail", "ras laffan", "mesaieed", "al wakrah"] },
  { country: "Oman", region: "GCC", points: 9, aliases: ["oman", "sultanate of oman"], cities: ["muscat", "sohar", "duqm", "salalah", "nizwa"] },
  { country: "Bahrain", region: "GCC", points: 9, aliases: ["bahrain"], cities: ["manama", "muharraq", "sitra"] },
  { country: "Kuwait", region: "GCC", points: 9, aliases: ["kuwait"], cities: ["kuwait city", "ahmadi", "jahra"] },
  { country: "Pakistan", region: "South Asia", points: 9, aliases: ["pakistan"], cities: ["karachi", "lahore", "islamabad", "rawalpindi", "jhimpir", "hyderabad", "multan", "faisalabad", "peshawar", "quetta", "thatta", "gharo", "port qasim", "sialkot"] },
  { country: "United Kingdom", region: "Europe", points: 8, aliases: ["united kingdom", "uk", "northern ireland", "england", "scotland", "wales", "great britain"], cities: ["london", "manchester", "birmingham", "glasgow", "edinburgh", "aberdeen", "leeds", "bristol"] },
  { country: "Australia", region: "Oceania", points: 8, aliases: ["australia"], cities: ["sydney", "melbourne", "perth", "brisbane", "adelaide", "darwin"] },
  { country: "Indonesia", region: "Southeast Asia", points: 8, aliases: ["indonesia"], cities: ["jakarta", "surabaya", "balikpapan", "batam", "bekasi", "tangerang", "karawang", "cilegon", "medan", "semarang", "bandung", "makassar", "morowali", "samarinda", "pekanbaru"] },
  { country: "Malaysia", region: "Southeast Asia", points: 8, aliases: ["malaysia"], cities: ["kuala lumpur", "johor bahru", "johor", "penang", "pulau pinang", "selangor", "shah alam", "petaling jaya", "klang", "kulim", "senai", "pasir gudang", "pengerang", "bintulu", "kuching", "kota kinabalu", "miri", "labuan", "sarawak", "cyberjaya", "putrajaya"] },
  { country: "Singapore", region: "Southeast Asia", points: 8, aliases: ["singapore"], cities: ["jurong"] },
  { country: "New Zealand", region: "Oceania", points: 8, aliases: ["new zealand"], cities: ["auckland", "wellington", "christchurch"] },
  { country: "Ireland", region: "Europe", points: 7, aliases: ["ireland"], cities: ["dublin", "cork"] },
  { country: "Germany", region: "Europe", points: 7, aliases: ["germany"], cities: ["berlin", "hamburg", "munich"] },
  { country: "Netherlands", region: "Europe", points: 7, aliases: ["netherlands"], cities: ["amsterdam", "rotterdam"] },
  { country: "Poland", region: "Europe", points: 7, aliases: ["poland"], cities: ["warsaw"] },
  { country: "Spain", region: "Europe", points: 7, aliases: ["spain"], cities: ["madrid", "barcelona"] },
  { country: "Egypt", region: "Africa", points: 7, aliases: ["egypt"], cities: ["cairo"] },
  { country: "Morocco", region: "Africa", points: 7, aliases: ["morocco"], cities: ["casablanca", "rabat"] },
  { country: "South Africa", region: "Africa", points: 7, aliases: ["south africa"], cities: ["johannesburg", "cape town"] },
  { country: "Kenya", region: "Africa", points: 7, aliases: ["kenya"], cities: ["nairobi"] },
  { country: "Nigeria", region: "Africa", points: 7, aliases: ["nigeria"], cities: ["lagos", "abuja"] },
  { country: "Iraq", region: "Middle East", points: 6, aliases: ["iraq"], cities: ["baghdad", "basra", "erbil"] },
  { country: "Jordan", region: "Middle East", points: 6, aliases: ["jordan"], cities: ["amman"] },
  { country: "Canada", region: "North America", points: 6, aliases: ["canada"], cities: ["toronto", "calgary", "vancouver"] },
  { country: "United States", region: "North America", points: 6, aliases: ["united states", "usa"], cities: ["houston", "new york"] },
];

export const DEFAULT_COUNTRY_POINTS = 6;
export const UNKNOWN_COUNTRY_POINTS = 5;
