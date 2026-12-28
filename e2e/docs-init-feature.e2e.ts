import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "fs";
import { join } from "path";
import { run, createTempProject, cleanupTempProject, writeConfigFile } from "./helpers";

const defaultDocsDir = "docs/ai";
const defaultPhases = ["requirements", "design", "planning", "implementation", "testing"];

function utcDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function assertPhaseTemplate(projectDir: string, relativePath: string, phase: string): void {
  const generated = readFileSync(join(projectDir, relativePath), "utf-8");
  const template = readFileSync(
    join(__dirname, "..", "packages", "cli", "templates", "phases", `${phase}.md`),
    "utf-8",
  );
  expect(generated).toMatch(new RegExp(`^---\\r?\\nphase: ${phase}\\r?\\n`));
  expect(generated).toBe(template);
}

describe("docs init-feature command", () => {
  let projectDir: string;

  beforeEach(() => {
    projectDir = createTempProject();
  });

  afterEach(() => {
    cleanupTempProject(projectDir);
  });

  it("creates date-prefixed templates for configured phases and lists their paths", () => {
    const phases = [...defaultPhases, "deployment", "monitoring"];
    writeConfigFile(projectDir, { phases });
    const before = utcDate();
    const result = run("docs init-feature sample", { cwd: projectDir, env: { TZ: "UTC" } });
    const after = utcDate();

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Created 7 feature docs for sample.");
    expect(readdirSync(join(projectDir, defaultDocsDir)).sort()).toEqual([...phases].sort());
    for (const phase of phases) {
      const files = readdirSync(join(projectDir, defaultDocsDir, phase));
      expect(files).toHaveLength(1);
      expect([`${before}-feature-sample.md`, `${after}-feature-sample.md`]).toContain(files[0]);
      const relativePath = join(defaultDocsDir, phase, files[0]);
      expect(result.stdout).toContain(relativePath);
      assertPhaseTemplate(projectDir, relativePath, phase);
    }
  });

  it("uses custom docs paths and returns JSON for a normalized feature name", () => {
    const docsDir = "custom/docs";
    const phases = ["testing", "requirements"];
    writeConfigFile(projectDir, { phases, paths: { docs: docsDir } });
    const before = utcDate();
    const result = run("docs init-feature feature-sample --json", {
      cwd: projectDir,
      env: { TZ: "UTC" },
    });
    const after = utcDate();

    expect(result.exitCode).toBe(0);
    const payload = JSON.parse(result.stdout);
    expect([before, after]).toContain(payload.date);
    const files = phases.map((phase) => ({
      phase,
      path: join(docsDir, phase, `${payload.date}-feature-sample.md`),
    }));
    expect(payload).toEqual({ feature: "sample", date: payload.date, docsDir, files });
    expect(readdirSync(join(projectDir, docsDir)).sort()).toEqual([...phases].sort());
    expect(existsSync(join(projectDir, defaultDocsDir))).toBe(false);
    for (const file of files) {
      expect(readdirSync(join(projectDir, docsDir, file.phase))).toEqual([
        `${payload.date}-feature-sample.md`,
      ]);
      assertPhaseTemplate(projectDir, file.path, file.phase);
    }
  });

  it("does not overwrite existing docs or partially create other phases on collision", () => {
    writeConfigFile(projectDir, { phases: ["requirements", "design"] });
    mkdirSync(join(projectDir, defaultDocsDir, "design"), { recursive: true });
    const marker = "Preserve this existing handwritten document.\n";
    // Seed today and tomorrow so crossing UTC midnight cannot make the fixture miss the collision.
    const now = new Date();
    const collisionPaths = [utcDate(now), utcDate(new Date(now.getTime() + 86_400_000))].map(
      (date) => join(defaultDocsDir, "design", `${date}-feature-sample.md`),
    );
    for (const path of collisionPaths) {
      writeFileSync(join(projectDir, path), marker);
    }

    const result = run("docs init-feature sample --json", { cwd: projectDir, env: { TZ: "UTC" } });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Feature docs already exist:");
    expect(collisionPaths.some((path) => result.stderr.includes(path))).toBe(true);
    expect(result.stdout.trim()).toBe("");
    for (const path of collisionPaths) {
      expect(readFileSync(join(projectDir, path), "utf-8")).toBe(marker);
    }
    expect(existsSync(join(projectDir, defaultDocsDir, "requirements"))).toBe(false);
  });

  it.each(["bad name", "../escape", "feature-"])(
    "rejects invalid name %s without creating docs",
    (name) => {
      writeConfigFile(projectDir, { phases: ["requirements"] });
      const result = run(`docs init-feature "${name}" --json`, { cwd: projectDir });
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(`Invalid feature name: ${name}`);
      expect(result.stdout.trim()).toBe("");
      expect(existsSync(join(projectDir, defaultDocsDir))).toBe(false);
    },
  );

  it.each([
    ["missing config", undefined],
    ["empty phases", { phases: [] }],
  ])("uses defaults with %s", (_label, config) => {
    if (config) writeConfigFile(projectDir, config);
    const before = utcDate();
    const result = run("docs init-feature sample --json", { cwd: projectDir, env: { TZ: "UTC" } });
    const after = utcDate();

    expect(result.exitCode).toBe(0);
    const payload = JSON.parse(result.stdout);
    expect([before, after]).toContain(payload.date);
    const files = defaultPhases.map((phase) => ({
      phase,
      path: join(defaultDocsDir, phase, `${payload.date}-feature-sample.md`),
    }));
    expect(payload).toEqual({
      feature: "sample",
      date: payload.date,
      docsDir: defaultDocsDir,
      files,
    });
    expect(readdirSync(join(projectDir, defaultDocsDir)).sort()).toEqual([...defaultPhases].sort());
    for (const file of files) {
      assertPhaseTemplate(projectDir, file.path, file.phase);
    }
  });
});
