import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  entityId, modeFor, nextPosition, profiles as defaultProfiles, type Fixture, type Profile,
} from "../domain/fixtures";
import type { Input } from "../domain/frames";
import type { FixtureTypeV1, FixtureV1, PatchBreakV1, PlacementV1, ProjectV1 } from "../domain/project";
import { projectAssetSourceV1, projectCommandsV1 } from "../shared/ipc";
import { InputBar } from "../features/input/InputBar";
import { useInput } from "../features/input/useInput";
import { PatchEditor } from "../features/patch/PatchEditor";
import { FixturePlot } from "../features/plot/FixturePlot";
import { ShowImportPanel } from "../features/imports/ShowImportPanel";
import { importShow, type Show } from "../domain/show";
import { PdfPlanPlot } from "../features/plot/PdfPlanPlot";
import type { ProjectCommandsV1 } from "../shared/ipc";

type DeskProps = {
  input: Input;
  title: string;
  children: ReactNode;
  chooseShow?: () => Promise<Show | null>;
  projectCommands?: ProjectCommandsV1;
};

function newProjectId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "00000000-0000-4000-8000-000000000001";
}

function emptyProject(name: string): ProjectV1 {
  return {
    schemaVersion: 1,
    id: newProjectId(),
    name,
    pdfAssets: [],
    pages: [],
    fixtureTypes: [],
    fixtures: [],
    devices: [],
    placements: [],
    associations: [],
  };
}

export function Desk({ input, title, children, chooseShow, projectCommands = projectCommandsV1 }: DeskProps) {
  const [fixtures, onChange] = useState<Fixture[]>([]);
  const [library, setLibrary] = useState<readonly Profile[]>(defaultProfiles);
  const [selectedId, onSelect] = useState<string | null>(null);
  const [initialProject] = useState<ProjectV1>(() => emptyProject(title));
  const [project, setProject] = useState<ProjectV1>(initialProject);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [baseline, setBaseline] = useState(() => JSON.stringify(initialProject));
  const [fileName, setFileName] = useState("");
  const [projectMessage, setProjectMessage] = useState("");
  const [projectError, setProjectError] = useState("");
  const [openMenu, setOpenMenu] = useState<"file" | "edit" | "view" | null>(null);
  const [showPatch, setShowPatch] = useState(true);
  const menuRef = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(project) !== baseline;
  const universes = [...new Set(fixtures.map(f => f.universe))].sort((a, b) => a - b);
  const monitor = useInput(input, universes.join(","));
  const editor = { fixtures, selectedId, onSelect, onChange: changeFixtures };
  const selectedPage = project.pages.find(page => page.id === selectedPageId) ?? project.pages[0] ?? null;

  function syncSessionPatch(nextFixtures: Fixture[], nextLibrary = library) {
    setProject(current => {
      const retainedIds = new Set(current.fixtureTypes.map(type => type.id));
      for (const fixture of nextFixtures) retainedIds.add(fixture.profileId);
      const projectProfiles = nextLibrary.filter(profile =>
        retainedIds.has(profile.id) || !defaultProfiles.some(builtin => builtin.id === profile.id),
      );
      const fixtureTypes: FixtureTypeV1[] = projectProfiles.map(profile => ({
        id: profile.id,
        name: Array.from(profile.name).slice(0, 64).join("") || "Fixture type",
        modes: profile.modes.map(mode => ({
          id: mode.id,
          name: Array.from(mode.name).slice(0, 64).join("") || "Mode",
          footprint: Math.max(1, mode.footprint),
          channels: Object.fromEntries(
            Object.entries(mode.channels).filter((entry): entry is [string, number] => entry[1] !== undefined),
          ) as FixtureTypeV1["modes"][number]["channels"],
        })),
      }));
      const savedById = new Map(current.fixtures.map(fixture => [fixture.id, fixture] as const));
      const updated: FixtureV1[] = [];
      for (const fixture of nextFixtures) {
        const mode = modeFor(fixture, nextLibrary);
        if (!mode) continue;
        const old = savedById.get(fixture.id);
        const priorBreak = old?.patchBreaks.find(item => item.breakNumber === 1);
        const patchBreak: PatchBreakV1 = {
          id: priorBreak?.id ?? entityId(),
          breakNumber: 1,
          address: fixture.address,
          footprint: Math.max(1, mode.footprint),
          protocolAddress: { kind: "sacn", universe: fixture.universe },
        };
        updated.push({
          id: fixture.id,
          name: fixture.name,
          typeId: fixture.profileId,
          modeId: fixture.modeId,
          patchBreaks: [patchBreak],
        });
      }
      const unsupported = current.fixtures.filter(fixture => {
        const simpleSacnPatch = fixture.patchBreaks.length === 1 &&
          fixture.patchBreaks[0]?.protocolAddress.kind === "sacn";
        return !simpleSacnPatch ||
          nextFixtures.some(item => item.id === fixture.id && !modeFor(item, nextLibrary));
      });
      const knownTypes = new Map(fixtureTypes.map(type => [type.id, type] as const));
      for (const fixture of unsupported) {
        if (!knownTypes.has(fixture.typeId)) {
          const previous = current.fixtureTypes.find(type => type.id === fixture.typeId);
          if (previous) knownTypes.set(previous.id, previous);
        }
      }
      const persistedFixtureIds = new Set([...updated, ...unsupported].map(fixture => fixture.id));
      const placements = current.placements.filter(item =>
        item.target.kind !== "fixture" || persistedFixtureIds.has(item.target.id),
      );
      for (const fixture of nextFixtures) {
        if (!modeFor(fixture, nextLibrary) || placements.some(item => item.target.kind === "fixture" && item.target.id === fixture.id)) continue;
        if (selectedPage) {
          placements.push({
            target: { kind: "fixture", id: fixture.id },
            pageId: selectedPage.id,
            x: fixture.x / 100,
            y: fixture.y / 100,
            rotationDeg: 0,
          });
        }
      }
      return {
        ...current,
        fixtureTypes: [...knownTypes.values()],
        fixtures: [...updated, ...unsupported],
        placements,
      };
    });
  }

  function changeFixtures(next: Fixture[]) {
    onChange(next);
    syncSessionPatch(next);
  }

  function fromProject(saved: ProjectV1) {
    const savedLibrary: Profile[] = saved.fixtureTypes.map(type => ({
      id: type.id, name: type.name, modes: type.modes.map(mode => ({ ...mode })), source: "Project",
    }));
    const nextLibrary = [...defaultProfiles, ...savedLibrary.filter(type =>
      !defaultProfiles.some(defaultType => defaultType.id === type.id),
    )];
    const nextFixtures: Fixture[] = [];
    for (const fixture of saved.fixtures) {
      if (fixture.patchBreaks.length !== 1) continue;
      const patchBreak = fixture.patchBreaks[0]!;
      if (patchBreak.protocolAddress.kind !== "sacn") continue;
      const placement = saved.placements.find(item =>
        item.target.kind === "fixture" && item.target.id === fixture.id,
      );
      const position = nextPosition(nextFixtures);
      nextFixtures.push({
        id: fixture.id,
        name: fixture.name,
        profileId: fixture.typeId,
        modeId: fixture.modeId,
        universe: patchBreak.protocolAddress.universe,
        address: patchBreak.address,
        x: placement ? Math.round(placement.x * 100) : position.x,
        y: placement ? Math.round(placement.y * 100) : position.y,
      });
    }
    setLibrary(nextLibrary);
    onChange(nextFixtures);
    onSelect(nextFixtures[0]?.id ?? null);
  }

  useEffect(() => {
    function closeMenus(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpenMenu(null);
    }
    document.addEventListener("pointerdown", closeMenus);
    return () => document.removeEventListener("pointerdown", closeMenus);
  }, []);

  function menuKeys(event: ReactKeyboardEvent<HTMLButtonElement>, menu: "file" | "edit" | "view") {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpenMenu(openMenu === menu ? null : menu);
    }
  }

  function currentProject() {
    return project ?? emptyProject(title);
  }

  async function openProject() {
    if (dirty && !window.confirm("Discard unsaved project changes and open another project?")) return;
    setProjectError("");
    setProjectMessage("");
    const result = await projectCommands.open_project_v1();
    if (result.status === "cancelled") return;
    if (result.status === "error") {
      setProjectError(result.error.message);
      return;
    }
    setProject(result.value.project);
    fromProject(result.value.project);
    setBaseline(JSON.stringify(result.value.project));
    setSelectedPageId(result.value.project.pages[0]?.id ?? null);
    setFileName("");
    setProjectMessage("Project opened locally. Session patch and live input remain separate.");
  }

  async function saveProject() {
    setProjectError("");
    setProjectMessage("");
    const result = await projectCommands.save_project_v1({ project: currentProject() });
    if (result.status === "cancelled") return;
    if (result.status === "error") {
      setProjectError(result.error.message);
      return;
    }
    setBaseline(JSON.stringify(currentProject()));
    setFileName(result.value.fileName);
    setProjectMessage(`Saved project as ${result.value.fileName}. Session patch remains in memory.`);
  }

  async function exportProject() {
    setProjectError("");
    setProjectMessage("");
    const result = await projectCommands.export_project_v1({ project: currentProject() });
    if (result.status === "cancelled") return;
    if (result.status === "error") {
      setProjectError(result.error.message);
      return;
    }
    setProjectMessage(`Exported a project copy as ${result.value.fileName}.`);
  }

  async function importPdf() {
    setProjectError("");
    setProjectMessage("");
    const result = await projectCommands.import_pdf_v1();
    if (result.status === "cancelled") return;
    if (result.status === "error") {
      setProjectError(result.error.message);
      return;
    }
    const firstPageId = result.value.pages[0]?.id;
    setProject(current => {
      const placements = [...current.placements];
      if (firstPageId) {
        const placed = new Set(placements.map(item => `${item.target.kind}:${item.target.id}`));
        const unplaced = current.fixtures.filter(fixture => !placed.has(`fixture:${fixture.id}`));
        for (const [index, fixture] of unplaced.entries()) {
          const columns = 16;
          placements.push({
            target: { kind: "fixture", id: fixture.id },
            pageId: firstPageId,
            x: ((index % columns) + 0.5) / columns,
            y: (Math.floor(index / columns) + 0.5) / columns,
            rotationDeg: 0,
          });
        }
      }
      const next: ProjectV1 = {
        ...current,
        pdfAssets: [...current.pdfAssets, result.value.asset],
        pages: [...current.pages, ...result.value.pages],
        placements,
      };
      return next;
    });
    setSelectedPageId(firstPageId ?? selectedPageId);
    setProjectMessage("PDF staged locally. Accept the page references to keep them in the project.");
  }

  function changePagePlacements(next: PlacementV1[]) {
    if (!selectedPage) return;
    setProject(current => ({
      ...current,
      placements: [
        ...current.placements.filter(item => item.pageId !== selectedPage.id),
        ...next.filter(item => item.pageId === selectedPage.id),
      ],
    }));
    onChange(fixtures.map(fixture => {
      const placement = next.find(item => item.target.kind === "fixture" && item.target.id === fixture.id);
      return placement ? { ...fixture, x: Math.round(placement.x * 100), y: Math.round(placement.y * 100) } : fixture;
    }));
  }

  function placeTarget(kind: "fixture" | "device", point: { x: number; y: number }, pageId: string) {
    const placed = new Set(project.placements.map(item => `${item.target.kind}:${item.target.id}`));
    const targetId = kind === "fixture"
      ? project.fixtures.find(item => !placed.has(`fixture:${item.id}`))?.id
      : project.devices.find(item => !placed.has(`device:${item.id}`))?.id;
    if (!targetId) {
      setProjectMessage(`There are no unplaced ${kind === "fixture" ? "fixtures" : "nodes"} to place.`);
      return;
    }
    setProject(current => ({
      ...current,
      placements: [...current.placements, {
        target: { kind, id: targetId },
        pageId,
        x: point.x,
        y: point.y,
        rotationDeg: 0,
      }],
    }));
    setProjectMessage(`${kind === "fixture" ? "Fixture" : "Node"} placed on the plan.`);
  }

  function addShow(show: Show, selectedFixtures: ReadonlySet<number>) {
    const selected = { ...show, fixtures: show.fixtures.filter((_, index) => selectedFixtures.has(index)) };
    const result = importShow(selected, fixtures, library);
    setLibrary(result.profiles);
    onChange(result.fixtures);
    syncSessionPatch(result.fixtures, result.profiles);
    if (result.fixtureCount) onSelect(result.fixtures.at(-1)?.id ?? null);
    return result;
  }
  return (
    <>
      <header className="app-bar">
        <strong className="brand">Luma</strong>
        <nav className="application-menu" aria-label="Application menu" ref={menuRef}>
          <div className="menu-root">
            <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={openMenu === "file"}
              onKeyDown={event => menuKeys(event, "file")} onClick={() => setOpenMenu(openMenu === "file" ? null : "file")}>File</button>
            {openMenu === "file" && (
              <div role="menu" className="menu-popup">
                <button role="menuitem" type="button" onClick={() => { setOpenMenu(null); void openProject(); }}>Open project…</button>
                <button role="menuitem" type="button" onClick={() => { setOpenMenu(null); void saveProject(); }}>Save project…</button>
                <button role="menuitem" type="button" onClick={() => { setOpenMenu(null); void exportProject(); }}>Export project copy…</button>
                <button role="menuitem" type="button" onClick={() => { setOpenMenu(null); void importPdf(); }}>Import PDF plan…</button>
                <a role="menuitem" href="#show-import" onClick={() => setOpenMenu(null)}>Import MA2 XML / MVR / GDTF…</a>
                <a role="menuitem" href="#dmxlan-import" onClick={() => setOpenMenu(null)}>Import dmXLAN…</a>
              </div>
            )}
          </div>
          <div className="menu-root">
            <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={openMenu === "edit"}
              onKeyDown={event => menuKeys(event, "edit")} onClick={() => setOpenMenu(openMenu === "edit" ? null : "edit")}>Edit</button>
            {openMenu === "edit" && (
              <div role="menu" className="menu-popup">
                <button role="menuitem" type="button" onClick={() => { setShowPatch(false); setOpenMenu(null); }}>Hide patch editor</button>
                <button role="menuitem" type="button" onClick={() => { setShowPatch(true); setOpenMenu(null); }}>Show patch editor</button>
              </div>
            )}
          </div>
          <div className="menu-root">
            <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={openMenu === "view"}
              onKeyDown={event => menuKeys(event, "view")} onClick={() => setOpenMenu(openMenu === "view" ? null : "view")}>View</button>
            {openMenu === "view" && (
              <div role="menu" className="menu-popup">
                <a role="menuitem" href="#venue-plan" onClick={() => setOpenMenu(null)}>Venue plan</a>
                <a role="menuitem" href="#patch-editor" onClick={() => { setShowPatch(true); setOpenMenu(null); }}>Patch editor</a>
              </div>
            )}
          </div>
        </nav>
        <div className="status-cluster">
          <span role="status" className={`badge ${dirty ? "unsaved" : ""}`}>{dirty ? "Unsaved" : fileName ? "Saved" : "Session"}</span>
          <span role="status" className="badge">{monitor.phase}</span>
        </div>
      </header>
      <main className="desk">
        <div className="eyebrow">Offline project · Session patch closes with the app</div>
        <h1>{project.name}</h1>
        <InputBar monitor={monitor} count={universes.length} />
        {projectError && <p role="alert">{projectError}</p>}
        {projectMessage && <p role="status">{projectMessage}</p>}
        <div className={`desk-grid${showPatch ? "" : " plot-only"}`}>
          <div id="venue-plan" className="central-plan">
            {selectedPage ? (
              <PdfPlanPlot
                page={selectedPage}
                pages={project.pages}
                placements={project.placements}
                assets={projectAssetSourceV1}
                labels={[
                  ...project.fixtures.map(item => ({ target: { kind: "fixture" as const, id: item.id }, label: item.name })),
                  ...project.devices.map(item => ({ target: { kind: "device" as const, id: item.id }, label: item.name })),
                ]}
                onPlacementsChanged={changePagePlacements}
                onPageChange={page => setSelectedPageId(page.id)}
                onPlaceTarget={placeTarget}
              />
            ) : (
              <>
                <section className="plan-empty" aria-labelledby="venue-plan-title">
                  <h2 id="venue-plan-title">Venue plan</h2>
                  <p>No PDF plan is loaded. Import a local PDF to begin.</p>
                  <button type="button" onClick={() => void importPdf()}>Import PDF plan</button>
                </section>
                <FixturePlot {...editor} frames={monitor.frames} library={library} />
              </>
            )}
          </div>
          {showPatch && (
            <aside id="patch-editor" className="side-editor" aria-label="Patch editor">
              <PatchEditor {...editor} onChange={changeFixtures} library={library} />
            </aside>
          )}
        </div>
        <div className="secondary-workflows">
          {chooseShow && (
            <div id="show-import">
              <ShowImportPanel choose={chooseShow} onImport={addShow} />
            </div>
          )}
          <div id="dmxlan-import">{children}</div>
        </div>
      </main>
    </>
  );
}
