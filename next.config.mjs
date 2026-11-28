/** @type {import('next').NextConfig} */
const nextConfig = {
  // Flyer uploads go through a server action. Pictures are capped at 4 MB (lib/flyers.ts), under
  // Vercel's 4.5 MB request limit; this leaves room for the rest of the form.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  // The Academy page was retired; lessons and classes are booked from the calendar.
  async redirects() {
    return [{ source: "/academy", destination: "/calendar", permanent: true }];
  },
};
export default nextConfig;
