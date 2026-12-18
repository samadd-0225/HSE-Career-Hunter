import { STARTER_PROFILE, toCandidate, type Profile } from "@/lib/profile";

export const starterProfile: Profile = {
  id: "00000000-0000-0000-0000-000000000001",
  email: null,
  phone: null,
  city: null,
  nationality: null,
  professional_summary: null,
  linkedin_url: null,
  total_experience_years: null,
  work_authorisation: [],
  profile_verified: false,
  verified_at: null,
  created_at: "",
  updated_at: "",
  ...STARTER_PROFILE,
  skills: [],
};

export const prefs = {
  preferred_countries: ["Saudi Arabia", "United Arab Emirates", "Qatar", "Oman", "Bahrain", "Kuwait", "Pakistan", "United Kingdom", "Australia", "New Zealand"],
  excluded_countries: [] as string[],
};

export const candidate = toCandidate(starterProfile, prefs);

export const POST_WIND_KSA = `We're hiring! 🚨

Position: HSE Engineer
Company: Desert Wind Power Co.
Location: Riyadh, Saudi Arabia

We are looking for an HSE Engineer for a 500 MW wind farm project.
Responsibilities:
• Conduct daily site inspections and HSE audits
• Manage the permit-to-work system, including hot work and confined space entry
• Deliver toolbox talks and inductions
• Lead incident investigation, root cause analysis and CAPA
• Prepare monthly HSE reports for the client and lenders (IFC Performance Standards)

Requirements:
- Bachelor's degree in Engineering
- NEBOSH IGC is mandatory
- 3+ years of HSE experience in renewable energy or construction
- Knowledge of ISO 45001 and ISO 14001

Package: SAR 9,000 - 12,000 per month, accommodation and transport provided. Visa provided.
Send your CV to careers@desertwind.example.com`;

export const POST_MULTI_ROLE = `Urgent requirement for a mega project in Doha, Qatar
Positions:
✅ HSE Officer – 4 Nos
✅ Safety Supervisor – 2 Nos
✅ Environmental Officer – 1 No
Minimum 5 years experience in GCC. NEBOSH or IOSH certificate required.
Qatari nationals only for the Environmental Officer role.
Interested candidates can share CV on WhatsApp +974 5555 1234`;

export const POST_NOT_A_JOB = `Proud to share that our team completed 1 million safe man-hours on the Jhimpir wind project! Thank you to every technician and engineer who made it possible. #safety #wind`;
