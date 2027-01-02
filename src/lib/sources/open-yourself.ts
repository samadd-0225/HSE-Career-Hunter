/**
 * Job sites with many HSE jobs that the app does not read, because the site
 * blocks or forbids it (checked 2026-12-28). The owner opens them.
 */
export const OPEN_YOURSELF: { name: string; country: string; url: string; why: string }[] = [
  { name: "Bureau of Emigration (BEOE)", country: "Pakistan to Gulf", url: "https://beoe.gov.pk/foreign-jobs", why: "Pakistan government list of approved overseas jobs, with the licensed agency's phone number" },
  { name: "careers.sa HSE jobs", country: "Saudi Arabia", url: "https://www.careers.sa/en/jobs/field/hse", why: "links to employers' own apply pages" },
  { name: "GulfTalent HSE jobs", country: "Saudi Arabia", url: "https://www.gulftalent.com/saudi-arabia/jobs/category/hse", why: "set a job alert here and the app reads the emails" },
  { name: "SEEK HSE Advisor jobs", country: "Australia", url: "https://au.seek.com/hse-advisor-jobs", why: "Australia's biggest job site; check that the employer sponsors visas" },
  { name: "JobStreet HSE jobs", country: "Singapore", url: "https://sg.jobstreet.com/hse-engineer-jobs", why: "Singapore's biggest job site (owned by SEEK); check that the employer sponsors visas" },
  { name: "JobStreet HSE jobs", country: "Malaysia", url: "https://my.jobstreet.com/esh-engineer-jobs", why: "Malaysia's biggest job site; check that the employer sponsors visas" },
  { name: "JobStreet EHS jobs", country: "Indonesia", url: "https://id.jobstreet.com/ehs-jobs", why: "Indonesia's biggest job site; many adverts are in Indonesian" },
];
