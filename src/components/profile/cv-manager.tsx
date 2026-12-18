"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, FileText, Loader2, Star, Trash2, Upload, ChevronDown, ChevronUp, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { applyCvToProfile, deleteDocument, getDocumentUrl, uploadDocument, setDefaultDocument, updateDocument } from "@/app/actions/documents";
import type { ParsedCv } from "@/lib/cv/parse";
import { formatDate } from "@/lib/format";

export const CV_TYPES = [
  { value: "hse_engineer", label: "HSE Engineer CV" },
  { value: "environmental_sustainability", label: "Environmental / Sustainability CV" },
  { value: "hse_compliance", label: "HSE Compliance CV" },
  { value: "international_hse", label: "International HSE CV" },
  { value: "other", label: "Other" },
] as const;

export interface CvDocument {
  id: string;
  file_name: string;
  document_type: string;
  version_label: string | null;
  file_size: number | null;
  parse_status: string;
  parse_error: string | null;
  parsed_content: ParsedCv | null;
  is_default: boolean;
  verified: boolean;
  created_at: string;
}

const ACCEPT = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const selectCls = "h-9 rounded-xl border border-input bg-white px-3 text-sm";

function Found({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex gap-2">
      <dt className="w-36 shrink-0 text-muted-foreground">{label}</dt>
      <dd className={value ? "text-navy-deep" : "text-muted-foreground"}>{value || "Not in this CV"}</dd>
    </div>
  );
}

function ParsedReview({ doc }: { doc: CvDocument }) {
  const pc = doc.parsed_content!;
  const cv = pc.profile;
  const router = useRouter();
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [pending, start] = useTransition();
  const apply = (mode: "fill" | "replace") =>
    start(async () => {
      const res = await applyCvToProfile(doc.id, mode);
      if (res.ok) toast.success(res.message ?? "Profile updated");
      else toast.error(res.error);
      setConfirmReplace(false);
      router.refresh();
    });

  return (
    <div className="space-y-4 rounded-xl bg-[#f7f9fc] p-4 text-sm">
      <p className="text-muted-foreground">
        What this CV states ({pc.wordCount.toLocaleString()} words{pc.truncated ? ", long file shortened" : ""}). When you uploaded it, these details filled the empty parts of your profile. Anything the CV doesn&apos;t state was left for you to add.
      </p>
      {cv ? (
        <dl className="grid gap-1.5 md:grid-cols-2">
          <Found label="Name" value={cv.full_name} />
          <Found label="Headline" value={cv.headline} />
          <Found label="Email" value={cv.email} />
          <Found label="Phone" value={cv.phone} />
          <Found label="Location" value={[cv.city, cv.country].filter(Boolean).join(", ")} />
          <Found label="Nationality" value={cv.nationality} />
          <Found label="Current role" value={[cv.current_position, cv.organisation].filter(Boolean).join(" at ")} />
          <Found label="Years of experience" value={cv.total_experience_years !== null ? `${cv.total_experience_years} (stated in the CV)` : null} />
          <Found label="LinkedIn" value={cv.linkedin_url} />
          <Found label="Portfolio" value={cv.portfolio_url} />
          <Found label="Roles" value={cv.experience.length ? cv.experience.map((e) => `${e.title}${e.organisation ? `, ${e.organisation}` : ""} (${[e.start, e.end].filter(Boolean).join(" – ")})`).join("; ") : null} />
          <Found label="Education" value={cv.education.length ? cv.education.map((e) => [e.degree, e.institution, e.year].filter(Boolean).join(", ")).join("; ") : null} />
          <Found label="Certifications" value={cv.certifications.length ? cv.certifications.map((c) => c.name + (c.status === "in_progress" ? " (in progress)" : "")).join("; ") : null} />
          <Found label="Skills" value={cv.skills.length ? cv.skills.join(", ") : null} />
        </dl>
      ) : (
        <p className="text-muted-foreground">This CV was uploaded before automatic filling existed. Use the buttons below to read it into your profile.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending} onClick={() => apply("fill")}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}Fill missing details from this CV
        </Button>
        {confirmReplace ? (
          <>
            <span>Replace your profile details with this CV&apos;s wherever it states one?</span>
            <Button size="sm" variant="destructive" disabled={pending} onClick={() => apply("replace")}>Replace</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmReplace(false)}>Cancel</Button>
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirmReplace(true)}>Replace profile details with this CV</Button>
        )}
      </div>
    </div>
  );
}

function DocRow({ doc }: { doc: CvDocument }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(doc.document_type);
  const [label, setLabel] = useState(doc.version_label ?? "");
  const [verified, setVerified] = useState(doc.verified);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const res = await fn();
      if (res.ok) toast.success(res.message ?? "Done");
      else toast.error(res.error ?? "Something went wrong");
      router.refresh();
    });

  return (
    <li className="rounded-2xl border border-border bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy-deep text-yellow"><FileText className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-navy-deep">{doc.version_label || doc.file_name}</p>
          <p className="text-xs text-muted-foreground">
            {CV_TYPES.find((t) => t.value === doc.document_type)?.label} · {doc.file_name} · {doc.file_size ? `${Math.round(doc.file_size / 1024)} KB` : ""} · {formatDate(doc.created_at)}
          </p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {doc.is_default && <span className="pill-yellow !px-2.5 !py-0.5 !text-[11px]">Default</span>}
            {doc.parse_status === "parsed" ? <span className="pill-teal">Read</span> : <span className="pill-red" title={doc.parse_error ?? ""}>Couldn&apos;t read</span>}
            {doc.verified ? <span className="pill-teal">Checked by you</span> : <span className="pill-grey">Not checked</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => {
            const res = await getDocumentUrl(doc.id);
            if (res.ok) window.location.assign(res.url);
            else toast.error(res.error);
          })}><Download />Download</Button>
          {!doc.is_default && <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setDefaultDocument(doc.id))}><Star />Make default</Button>}
          <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? <ChevronUp /> : <ChevronDown />}Details</Button>
        </div>
      </div>
      {doc.parse_error && <p className="mt-2 text-xs text-red-700">{doc.parse_error}</p>}
      {open && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
            <div className="space-y-1"><Label>CV version</Label>
              <select className={selectCls + " w-full"} value={type} onChange={(e) => setType(e.target.value)}>{CV_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
            </div>
            <div className="space-y-1"><Label>Label</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} placeholder="e.g. Gulf wind projects 2026" /></div>
            <label className="flex items-center gap-2 pb-2 text-sm"><Switch checked={verified} onCheckedChange={setVerified} />Checked</label>
            <Button size="sm" disabled={pending} onClick={() => run(() => updateDocument(doc.id, { documentType: type, versionLabel: label, verified }))}><Save />Save</Button>
          </div>
          {doc.parsed_content && doc.parse_status === "parsed" && <ParsedReview doc={doc} />}
          {confirmDelete ? (
            <div className="flex items-center gap-2 text-sm">
              <span>Delete this CV file permanently?</span>
              <Button size="sm" variant="destructive" disabled={pending} onClick={() => run(() => deleteDocument(doc.id))}><Trash2 />Delete</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setConfirmDelete(true)}><Trash2 />Delete CV</Button>
          )}
        </div>
      )}
    </li>
  );
}

export function CvManager({ documents }: { documents: CvDocument[] }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState<string>("hse_engineer");
  const [label, setLabel] = useState("");
  const [uploading, setUploading] = useState(false);

  const upload = async () => {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) return toast.error("File is larger than 4 MB.");
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".pdf") && !lower.endsWith(".docx")) return toast.error("Upload a PDF or Word (.docx) file.");
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("documentType", type);
      if (label) form.set("versionLabel", label);
      const res = await uploadDocument(form);
      if (!res.ok) throw new Error(res.error);
      toast.success(res.message ?? "Uploaded");
      setFile(null);
      setLabel("");
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="glass space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="text-lg">Upload a CV version</h2>
          <p className="text-sm text-muted-foreground">PDF or Word (.docx), up to 4 MB. Files are stored privately; only you can open them. What the CV states fills the empty parts of your profile automatically.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-end">
          <div className="space-y-1"><Label htmlFor="cv-file">File</Label><Input id="cv-file" ref={inputRef} type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
          <div className="space-y-1"><Label htmlFor="cv-type">CV version</Label>
            <select id="cv-type" className={selectCls + " w-full"} value={type} onChange={(e) => setType(e.target.value)}>{CV_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
          </div>
          <div className="space-y-1"><Label htmlFor="cv-label">Label (optional)</Label><Input id="cv-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} /></div>
          <Button onClick={upload} disabled={!file || uploading}>{uploading ? <Loader2 className="animate-spin" /> : <Upload />}Upload</Button>
        </div>
      </div>
      {documents.length === 0 ? (
        <p className="glass p-6 text-center text-sm text-muted-foreground">No CVs uploaded yet. Add your HSE Engineer, Environmental / Sustainability, HSE Compliance and International HSE versions.</p>
      ) : (
        <ul className="space-y-3">{documents.map((d) => <DocRow key={d.id} doc={d} />)}</ul>
      )}
    </div>
  );
}
