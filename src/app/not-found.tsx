import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-5 py-20 text-center">
      <p className="eyebrow">404</p>
      <h1 className="title-gradient mt-2 text-3xl">Page not found</h1>
      <Link href="/" className="mt-4 inline-block font-bold text-cyan-ink hover:underline">Back to overview</Link>
    </div>
  );
}
