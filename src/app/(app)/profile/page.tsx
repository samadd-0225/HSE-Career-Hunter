import { PageHeader } from "@/components/shared/page-header";
import { ProfileForm } from "@/components/profile/profile-form";
import { CvManager, type CvDocument } from "@/components/profile/cv-manager";
import { RescoreButton } from "@/components/jobs/rescore-button";
import { getProfile, requireUser } from "@/lib/data";
import { profileCompleteness } from "@/lib/profile";

export const metadata = { title: "My CV & Profile" };

export default async function ProfilePage() {
  const { supabase, user } = await requireUser();
  const profile = await getProfile();
  const { data: docs, error } = await supabase
    .from("candidate_documents")
    .select("id, file_name, document_type, version_label, file_size, parse_status, parse_error, parsed_content, is_default, verified, created_at")
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load your CVs: ${error.message}`);
  const completeness = profileCompleteness(profile);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="My CV & profile"
        title="Your candidate profile"
        description="Every match score and application email uses only what is here. Nothing is invented: if a detail is missing, it is left out or flagged for you to check."
        actions={<RescoreButton label="Re-score all jobs" />}
      />
      <div className="glass flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
        <div className="flex-1">
          <p className="text-sm font-bold text-navy-deep">Profile {completeness.percent}% complete {profile.profile_verified ? "· verified by you" : "· not verified yet"}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-grey"><div className="h-full rounded-full bg-gradient-to-r from-yellow to-teal" style={{ width: `${completeness.percent}%` }} /></div>
          {completeness.missing.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Still to add: {completeness.missing.join(", ")}.</p>}
        </div>
      </div>
      <ProfileForm profile={profile} />
      <section id="cvs" className="scroll-mt-24 space-y-4">
        <h2 className="title-gradient text-2xl">CV versions</h2>
        <CvManager
          userId={user.id}
          documents={(docs ?? []) as CvDocument[]}
          profileSkills={[...profile.skills, ...profile.experience_areas]}
          profileCerts={profile.certifications.map((c) => c.name)}
        />
      </section>
    </div>
  );
}
