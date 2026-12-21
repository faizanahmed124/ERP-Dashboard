/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Old links keep working: the Workforce page was folded into Employees.
  async redirects() {
    return [
      { source: "/", destination: "/overview", permanent: false },
      { source: "/workforce", destination: "/employees", permanent: false },
      { source: "/headcount", destination: "/employees", permanent: false },
    ];
  },
};

export default nextConfig;
