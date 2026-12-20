import { defineRailway, github, project, service } from "railway/iac";
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "Core";
export default defineRailway(() => {
  const Core = service("Core", {
    source: github("The-Angel-OS/angels-os"),
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    healthcheck: "/api/health",
    healthcheckTimeout: 300,
    deploy: { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 5 },
    replicas: { "us-west2": 1 },
    domains: ["*.spacesangels.com", "spacesangels.com"],
    networking: { privateNetworkEndpoint: "core" },
  });

  return project("angels-os", {
    variables: { managed: false },
    resources: [Core],
  });
});
