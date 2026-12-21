/**
 * Employers' own career sites, offered as a one-click starter list. Each
 * address was seen hosting HSE vacancies in the Gulf or Pakistan (evidence:
 * a job page found on that site, searched 2026-12-21). Nothing here is
 * assumed to work: when the owner adds the list, each site is checked live
 * and only sites the app may read are added; the rest are reported.
 */
export interface StarterCompany {
  name: string;
  url: string;
  countries: string[];
  evidence: string;
}

export const STARTER_COMPANIES: StarterCompany[] = [
  { name: "Saudi Aramco", url: "https://careers.aramco.com/expat_uk/", countries: ["Saudi Arabia"], evidence: "careers.aramco.com/expat_uk/job/Safety-Engineer-(Drilling-&-Workover-Operations)/857078323/" },
  { name: "ACWA Power", url: "https://careers.acwapower.com/", countries: ["Saudi Arabia", "United Arab Emirates", "Oman"], evidence: "careers.acwapower.com/job/HSE-Officer/857004323" },
  { name: "alfanar", url: "https://jobs.alfanar.com/", countries: ["Saudi Arabia", "United Arab Emirates"], evidence: "jobs.alfanar.com/DAR/job/Riyadh-HSE-Engineer/1265389401" },
  { name: "KAUST", url: "https://careers.kaust.edu.sa/", countries: ["Saudi Arabia"], evidence: "careers.kaust.edu.sa/job/HSE-Manager-(KCRI)/1157027601" },
  { name: "AtkinsRéalis", url: "https://careers.atkinsrealis.com/", countries: ["Saudi Arabia", "United Arab Emirates", "Qatar"], evidence: "careers.atkinsrealis.com/job/hse-engineer-in-saudi-arabia-jid-5610" },
  { name: "KBR", url: "https://careers.kbr.com/", countries: ["Saudi Arabia", "United Arab Emirates", "Qatar", "Kuwait"], evidence: "careers.kbr.com/us/en/job/R2106249/HSE-Specialist" },
  { name: "Bureau Veritas", url: "https://careers.bureauveritas.com/", countries: ["United Arab Emirates", "Saudi Arabia"], evidence: "careers.bureauveritas.com/job/Abu-Dhabi-HSE-Officer-Othe/1239630001" },
  { name: "Petrofac", url: "https://petrofac.referrals.selectminds.com/", countries: ["United Arab Emirates", "Oman", "Kuwait"], evidence: "petrofac.referrals.selectminds.com/jobs/advisor-ii-hsse-10229" },
  { name: "Mekdam Technical Services", url: "https://careers-page.com/mekdamtechnicalservices/", countries: ["Saudi Arabia", "Qatar"], evidence: "careers-page.com/mekdamtechnicalservices/job/6338YRRW (Sr HSE Site Engineer)" },
  { name: "Duncan & Ross", url: "https://careers-page.com/duncan-ross-management-consultancies/", countries: ["Saudi Arabia", "United Arab Emirates"], evidence: "careers-page.com/duncan-ross-management-consultancies/job/L55RYV63 (HSE Officers, Aramco approved)" },
  { name: "Lanco Group", url: "https://careers-page.com/lancogroupjobs/", countries: ["Saudi Arabia", "United Arab Emirates"], evidence: "careers-page.com/lancogroupjobs/job/X94VW343 (HSE Officer)" },
  { name: "Engro", url: "https://engrocorp.jobs.hr.cloud.sap/", countries: ["Pakistan"], evidence: "engrocorp.jobs.hr.cloud.sap/job/HSE-Officer/1331359066" },
];
