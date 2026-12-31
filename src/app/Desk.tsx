import type { Preview } from "../domain/dmxlan";
import { ImportPanel } from "../features/imports/ImportPanel";
import { NodeEditor } from "../features/nodes/NodeEditor";
import { usePlanNodes } from "../features/nodes/usePlanNodes";
import { nodePlacement } from "../features/nodes/planNodes";
import { SceneConsole } from '../features/scenes/SceneConsole';
import { NetworkPanel } from "../features/settings/NetworkPanel";
import { PinDialog } from "../features/settings/PinDialog";
import { readNetwork, persistNetwork, validateNetwork, type NetworkSettings } from "../features/settings/network";
import { highlightArm, highlightDisable, highlightSelection, highlightStatus, highlightVerify, inactiveHighlight } from "../shared/highlight";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  entityId, modeFor, nextPosition, profiles as defaultProfiles, type Fixture, type Profile,
} from "../domain/fixtures";
import type { Input } from "../domain/frames";
import { browserVenueSchema, type BrowserVenue } from "../domain/browserVenue";
import type { FixtureTypeV1, FixtureV1, PatchBreakV1, PlacementV1, ProjectV1 } from "../domain/project";
import { publishPlot, projectAssetSourceV1, projectCommandsV1 } from "../shared/ipc";
import { MenuBar } from "./MenuBar";
import { useInput } from "../features/input/useInput";
import { SacnPreview, previewUniverseKey } from "../features/input/SacnPreview";
import { PatchEditor } from "../features/patch/PatchEditor";
import { PatchedFixtureList } from "../features/patch/PatchedFixtureList";
import { FixturePlot } from "../features/plot/FixturePlot";
import { ShowImportPanel } from "../features/imports/ShowImportPanel";
import { OflPanel } from "../features/imports/OflPanel";
import { importShow, type FixtureMappings, type ProfileBatch, type Show } from "../domain/show";
import { PdfPlanPlot } from "../features/plot/PdfPlanPlot";
import type { ProjectCommandsV1, RecentProject } from "../shared/ipc";

type DeskProps = {
  input: Input;
  title: string;
  children?: ReactNode;
  chooseNodes?: () => Promise<Preview | null>;
  inventory?: ReactNode;
  releases?: ReactNode;
  chooseShow?: () => Promise<Show | null>;
  chooseProfiles?: () => Promise<ProfileBatch | null>;
  projectCommands?: ProjectCommandsV1;
  recent?: RecentProject;
  restoreWarning?: string;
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

function projectEditorState(saved: ProjectV1) {
  const savedLibrary: Profile[] = saved.fixtureTypes.map(type => ({
    id: type.id, name: type.name, modes: type.modes.map(mode => ({ ...mode })), source: "Project",
  }));
  const nextLibrary = [...defaultProfiles.map(type => savedLibrary.find(saved => saved.id === type.id) ?? type), ...savedLibrary.filter(type =>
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
    const position = placement
      ? { x: Math.round(placement.x * 100), y: Math.round(placement.y * 100) }
      : fixture.gridPosition ?? nextPosition(nextFixtures);
    nextFixtures.push({
      id: fixture.id,
      name: fixture.name,
      profileId: fixture.typeId,
      modeId: fixture.modeId,
      universe: patchBreak.protocolAddress.universe,
      address: patchBreak.address,
      source: fixture.source,
      markerSize: fixture.markerSize,
      hiddenFromPlot: fixture.hiddenFromPlot,
      rotationDeg: fixture.rotationDeg,
      panInvert: fixture.panInvert,
      tiltInvert: fixture.tiltInvert,
      ...position,
    });
  }
  return { nextLibrary, nextFixtures };
}

export function Desk({ input, title, children, chooseNodes, inventory, releases, chooseShow, chooseProfiles,
  projectCommands = projectCommandsV1, recent, restoreWarning }: DeskProps) {
  const [initialProject] = useState<ProjectV1>(() => recent?.project ?? emptyProject(title));
  const [initialPatch] = useState(() => projectEditorState(initialProject));
  const [fixtures, onChange] = useState<Fixture[]>(initialPatch.nextFixtures);
  const [library, setLibrary] = useState<readonly Profile[]>(initialPatch.nextLibrary);
  const [selectedId, onSelect] = useState<string | null>(initialPatch.nextFixtures[0]?.id ?? null);
  const [project, setProject] = useState<ProjectV1>(initialProject);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(initialProject.pages[0]?.id ?? null);
  const [baseline, setBaseline] = useState(() => JSON.stringify(initialProject));
  const [hasSavedProject, setHasSavedProject] = useState(Boolean(recent));
  const [fixtureDraftCount, setFixtureDraftCount] = useState(0);
  const [projectMessage, setProjectMessage] = useState("");
  const [projectError, setProjectError] = useState(restoreWarning ?? "");
  const [showPatch, setShowPatch] = useState(true);
  const [sidebar, setSidebar] = useState<"patch" | "scenes" | "sacn">("patch");
  const [previewUniverse, setPreviewUniverse] = useState(1);
  const [network, setNetwork] = useState<NetworkSettings>(readNetwork);
  const native = "__TAURI_INTERNALS__" in window;
  const [highlight, setHighlight] = useState(inactiveHighlight);
  const [highlightKnown, setHighlightKnown] = useState(!native);
  const [layoutLocked, setLayoutLocked] = useState(native);
  const [selectionIds, setSelectionIds] = useState<readonly string[]>(initialPatch.nextFixtures[0] ? [initialPatch.nextFixtures[0].id] : []);
  const [pinPurpose, setPinPurpose] = useState("");
  const pinRequest = useRef<{ verify: (pin: string) => Promise<boolean>; resolve: (ok: boolean) => void; previousPanel: string } | undefined>(undefined);
  const firstHighlightStatus = useRef(true);
  const lastHighlightSelection = useRef<string | undefined>(undefined);
  const highlightQueue = useRef(Promise.resolve());
  const highlightEpoch = useRef(0);
  const highlightArmedRef = useRef(false);
  highlightArmedRef.current = highlight.armed;
  const latestSelection = useRef("");
  const currentProject = useRef(project);
  currentProject.current = project;
  const highlightBusy = useRef(false);
  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    let timer: number;
    async function refresh() {
      if (!highlightBusy.current) {
        try {
          const epoch = highlightEpoch.current;
          const next = await highlightStatus();
          if (!cancelled && !highlightBusy.current && epoch === highlightEpoch.current) {
            setHighlight(next); setHighlightKnown(true);
            if (firstHighlightStatus.current) { setLayoutLocked(next.configured); firstHighlightStatus.current = false; }
          }
        } catch { if (!cancelled) setHighlightKnown(false); }
      }
      if (!cancelled) timer = window.setTimeout(refresh, 1000);
    }
    void refresh();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [native]);
  const selectionKey = useMemo(() => [...new Set(selectionIds.filter(id => project.fixtures.some(f => f.id === id)))].sort().join(","), [selectionIds, project.fixtures]);
  latestSelection.current = selectionKey;
  useEffect(() => {
    if (!native || !highlight.armed) { lastHighlightSelection.current = undefined; return; }
    const epoch = ++highlightEpoch.current;
    highlightQueue.current = highlightQueue.current.then(async () => {
      if (!highlightArmedRef.current || epoch !== highlightEpoch.current) return;
      const key = latestSelection.current;
      if (key === lastHighlightSelection.current) return;
      lastHighlightSelection.current = key;
      highlightBusy.current = true;
      try {
        const next = await highlightSelection(currentProject.current, key ? key.split(",") : []);
        if (epoch === highlightEpoch.current) setHighlight(next);
      } catch {
        if (epoch === highlightEpoch.current) {
          setHighlightKnown(false);
          try { setHighlight(await highlightDisable()); } catch { /* Native expiry remains active. */ }
        }
      } finally { highlightBusy.current = false; }
    });
  }, [native, highlight.armed, selectionKey]);
  const previewOpen = showPatch && sidebar === "sacn";
  function showScenes() { setShowPatch(true); setSidebar("scenes"); }
  function togglePreview() { setShowPatch(true); setSidebar(previewOpen ? "patch" : "sacn"); }
  const dialog = useRef<HTMLDialogElement>(null);
  const fileOperation = useRef(false);
  const [scenePhase, setScenePhase] = useState("idle");
  const [sceneUnsaved, setSceneUnsaved] = useState(false);
  const [sceneProjectGeneration, setSceneProjectGeneration] = useState(0);
  const [panel, setPanel] = useState("");
  function inspect(name: string) {
    setPanel(name);
    if (!dialog.current?.open) dialog.current?.showModal();
  }
  function cancelPin() {
    const pending = pinRequest.current;
    pinRequest.current = undefined;
    pending?.resolve(false);
    setPinPurpose("");
    if (pending?.previousPanel) setPanel(pending.previousPanel); else { setPanel(""); dialog.current?.close(); }
  }
  function requestPin(purpose: string, verify: (pin: string) => Promise<boolean>): Promise<boolean> {
    if (!native) return Promise.resolve(true); // Preview-only browser cannot send live output.
    if (!highlightKnown || !highlight.configured) { inspect("Network settings"); return Promise.resolve(false); }
    pinRequest.current?.resolve(false);
    return new Promise(resolve => {
      pinRequest.current = { verify, resolve, previousPanel: dialog.current?.open && panel !== "Verify PIN" ? panel : "" };
      setPinPurpose(purpose);
      inspect("Verify PIN");
    });
  }
  function requestPinFor(action: string) { return requestPin(action, highlightVerify); }
  async function verifyPin(pin: string) {
    const pending = pinRequest.current;
    if (!pending) return false;
    const ok = await pending.verify(pin);
    if (ok && pinRequest.current === pending) {
      pinRequest.current = undefined; pending.resolve(true);
      setPinPurpose(""); if (pending.previousPanel) setPanel(pending.previousPanel); else { setPanel(""); dialog.current?.close(); }
    } else if (ok && pending !== pinRequest.current && pending.verify !== highlightVerify) { void disarmHighlight(); }
    return ok;
  }
  async function disarmHighlight() {
    if (!native) return true;
    highlightEpoch.current++; highlightArmedRef.current = false;
    highlightBusy.current = true;
    try { await highlightQueue.current; setHighlight(await highlightDisable()); setHighlightKnown(true); return true; }
    catch { setHighlightKnown(false); setProjectError("Highlight status unknown. Check the lighting network before continuing."); return false; }
    finally { highlightBusy.current = false; }
  }
  function toggleHighlight() {
    if (highlight.armed || !highlightKnown) { void disarmHighlight(); return; }
    if (!native || scenePhase !== "idle") return;
    const error = validateNetwork(network, true);
    if (error) { setProjectError(error); inspect("Network settings"); return; }
    if (!window.confirm("Arm live Highlight? This may override the entire selected universe at the configured priority. Use only on an isolated lighting network.")) return;
    void requestPin("Arm Highlight", async pin => {
      highlightEpoch.current++; highlightBusy.current = true;
      try { await highlightQueue.current; const state = await highlightArm(pin, network); setHighlight(state); return state.armed; }
      catch { return false; }
      finally { highlightBusy.current = false; }
    });
  }
  function toggleLayoutLock() {
    void requestPinFor(layoutLocked ? "Unlock layout" : "Lock layout").then(ok => { if (ok) setLayoutLocked(value => !value); });
  }
  function saveNetwork(value: NetworkSettings) {
    if (highlight.armed || !highlightKnown || scenePhase !== "idle") return;
    persistNetwork(value); setNetwork(value);
  }
  function editPatch(create: boolean) {
    if (create || selectedDevice) { onSelect(null); setSelectionIds([]); }
    setSidebar("patch");
    setShowPatch(true);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".patch-editor input")?.focus());
  }
  const projectJson = useMemo(() => JSON.stringify(project), [project]);
  const projectDirty = sceneUnsaved || projectJson !== baseline;
  const universes = useMemo(() => [...new Set(fixtures.map(f => f.universe))].sort((a, b) => a - b), [fixtures]);
  const monitor = useInput(input, previewUniverseKey(universes, previewOpen ? previewUniverse : null), network.multicast, network.multicastInterface || undefined);
  const selectedDevice = project.devices.find(device => device.id === selectedId);
  function selectMarker(id: string | null) {
    onSelect(id); setSelectionIds(id ? [id] : []);
    if (id && project.devices.some(device => device.id === id)) {
      setSidebar("patch");
      setShowPatch(true);
      const placement = project.placements.find(item => item.target.kind === "device" && item.target.id === id);
      if (placement) setSelectedPageId(placement.pageId);
    }
  }
  const editor = { fixtures, selectedId, onSelect: selectMarker, onChange: changeFixtures };
  const selectPlotMarker = (id: string | null) => { onSelect(id); if (id && project.devices.some(device => device.id === id)) { setSidebar("patch"); setShowPatch(true); } };
  const selectedPage = project.pages.find(page => page.id === selectedPageId) ?? project.pages[0] ?? null;

  const nodes = usePlanNodes(project, setProject, selectedPage?.id, id => {
    setSidebar("patch");
    setShowPatch(true);
    onSelect(id); setSelectionIds([]);
  }, setProjectError);

  const hiddenFixtureIds = new Set(project.fixtures.filter(fixture => fixture.hiddenFromPlot).map(fixture => fixture.id));
  for (const fixture of fixtures) if (fixture.hiddenFromPlot) hiddenFixtureIds.add(fixture.id);
  const browserLayoutJson = useMemo(() => {
  const browserLayout: BrowserVenue = {
    markers: fixtures.map(({ id, name, universe, address, x, y, profileId, modeId, rotationDeg, panInvert, tiltInvert, hiddenFromPlot, markerSize }) => {
      const mode = modeFor({ profileId, modeId }, library);
      return { id, name, universe, address, x, y, rotationDeg, panInvert, tiltInvert, hiddenFromPlot, markerSize, channels: mode?.channels ?? {}, pixels: mode?.pixels, footprint: mode?.footprint ?? null };
    }),
    devices: nodes.plotted.map(({ id, name, x, y, markerSize }) => ({ id, name, x, y, detail: null, markerSize })),
    page: selectedPage,
    placements: selectedPage ? project.placements.filter(p => p.pageId === selectedPage.id) : [],
  };
    return JSON.stringify(browserLayout);
  }, [fixtures, library, project.devices, project.placements, selectedPage]);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const timer = window.setTimeout(() => {
      const layout = browserVenueSchema.safeParse(JSON.parse(browserLayoutJson));
      if (!layout.success) { setProjectError("Browser plot update failed."); return; }
      void publishPlot(layout.data).catch(() => setProjectError("Browser plot update failed."));
    }, 100);
    return () => window.clearTimeout(timer);
  }, [browserLayoutJson]);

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
          pixels: mode.pixels?.map(pixel => Object.fromEntries(
            Object.entries(pixel).filter(([attribute, channel]) =>
              ["intensity", "red", "green", "blue", "white", "amber"].includes(attribute) && channel !== undefined),
          )),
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
          source: fixture.source ?? old?.source,
          markerSize: fixture.markerSize,
      hiddenFromPlot: fixture.hiddenFromPlot,
          rotationDeg: fixture.rotationDeg,
          panInvert: fixture.panInvert,
          tiltInvert: fixture.tiltInvert,
          gridPosition: (selectedPage && old?.gridPosition) || {
            x: Math.max(0, Math.min(100, fixture.x)),
            y: Math.max(0, Math.min(100, fixture.y)),
          },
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

  function setFixtureVisibility(id: string, visible: boolean) {
    changeFixtures(fixtures.map(fixture => fixture.id === id ? { ...fixture, hiddenFromPlot: !visible } : fixture));
  }

  function changeFixtures(next: Fixture[]) {
    onChange(next);
    syncSessionPatch(next);
  }

  function fromProject(saved: ProjectV1) {
    const { nextLibrary, nextFixtures } = projectEditorState(saved);
    setLibrary(nextLibrary);
    onChange(nextFixtures);
    onSelect(nextFixtures[0]?.id ?? null); setSelectionIds(nextFixtures[0] ? [nextFixtures[0].id] : []);
  }

  const hasDrafts = fixtureDraftCount > 0 || nodes.drafts.size > 0;
  const dirty = projectDirty || hasDrafts;
  const unresolved = fixtures.find(fixture => !modeFor(fixture, library));

  function checkSaveReady() {
    if (hasDrafts) {
      setProjectError("Apply or discard all fixture and node edits before saving.");
      return false;
    }
    if (unresolved) {
      setProjectError("Resolve the fixture profile for " + unresolved.name + " in Fixture patch before saving.");
      return false;
    }
    return true;
  }

  async function runFileAction(action: () => Promise<void>) {
    if (fileOperation.current) {
      setProjectError("Wait for the current file operation to finish.");
      return;
    }
    fileOperation.current = true;
    try {
      await action();
    } catch {
      setProjectError("The desktop file operation could not be completed.");
    } finally {
      fileOperation.current = false;
    }
  }

  function newShow() {
    if (fileOperation.current) return;
    const allowDiscard = Boolean(dirty || unresolved);
    if (allowDiscard && !window.confirm("Discard unsaved changes and start a new show? Cancel to save your current show first.")) return;
    void runFileAction(() => resetShow(allowDiscard));
  }

  async function resetShow(allowDiscard: boolean) {
    if (!await disarmHighlight()) return;
    if (highlight.configured) setLayoutLocked(true);
    setProjectError("");
    setProjectMessage("");
    try {
      await projectCommands.new_show_v1(allowDiscard);
    } catch (cause) {
      const message = typeof cause === "object" && cause !== null && "message" in cause
        ? String(cause.message) : "The new show could not be created.";
      setProjectError(message);
      return;
    }
    const fresh = emptyProject("Untitled show");
    nodes.reset();
    setSceneUnsaved(false);
    setScenePhase("idle");
    setSceneProjectGeneration(generation => generation + 1);
    setProject(fresh);
    fromProject(fresh);
    setBaseline(JSON.stringify(fresh));
    setSelectedPageId(null);
    setFixtureDraftCount(0);
    setHasSavedProject(false);
    setSidebar("patch");
    setShowPatch(true);
    setPreviewUniverse(1);
    setPanel("");
    if (dialog.current?.open) dialog.current.close();
    setProjectMessage("New show created. Save it as a new project. Live output remains disarmed.");
  }

  function openProject() {
    if (fileOperation.current) return;
    if ((dirty || unresolved) && !window.confirm("Discard unsaved project changes and open another project?")) return;
    void runFileAction(loadProject);
  }

  async function loadProject() {
    if (!await disarmHighlight()) return;
    if (highlight.configured) setLayoutLocked(true);
    setProjectError("");
    setProjectMessage("");
    const result = await projectCommands.open_project_v1();
    if (result.status === "cancelled") return;
    if (result.status === "error") {
      setProjectError(result.error.message);
      return;
    }
    nodes.reset();
    setSceneUnsaved(false);
    setScenePhase("idle");
    setSceneProjectGeneration(generation => generation + 1);
    setProject(result.value.project);
    fromProject(result.value.project);
    setBaseline(JSON.stringify(result.value.project));
    setSelectedPageId(result.value.project.pages[0]?.id ?? null);
    setFixtureDraftCount(0);
    setHasSavedProject(true);
    setProjectMessage("Project opened locally. Live output remains disarmed.");
  }

  function saveProject() {
    if (fileOperation.current) return;
    setProjectError("");
    setProjectMessage("");
    if (!checkSaveReady()) return;
    void runFileAction(writeProject);
  }

  async function writeProject() {
    const snapshot = project;
    const result = await projectCommands.save_project_v1({ project: snapshot });
    if (result.status === "cancelled") return;
    if (result.status === "error") {
      setProjectError(result.error.message);
      return;
    }
    setBaseline(JSON.stringify(snapshot));
    setHasSavedProject(true);
    setProjectMessage(`Saved project as ${result.value.fileName}.`);
  }

  async function exportProject() {
    setProjectError("");
    setProjectMessage("");
    if (!checkSaveReady()) return;
    const result = await projectCommands.export_project_v1({ project });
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
    const result = await projectCommands.import_pdf_v1().catch(() => null);
    if (!result) {
      setProjectError("The desktop could not import this PDF. Check file access and try again.");
      return;
    }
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
        for (const device of nodes.plotted) {
          if (!placed.has(`device:${device.id}`)) placements.push(nodePlacement(device.id, device, firstPageId));
        }
        const unplaced = current.fixtures.filter(fixture => !placed.has(`fixture:${fixture.id}`));
        for (const [index, fixture] of unplaced.entries()) {
          const position = fixtures.find(item => item.id === fixture.id) ?? nextPosition(fixtures.slice(0, index));
          placements.push({
            target: { kind: "fixture", id: fixture.id },
            pageId: firstPageId,
            x: position.x / 100,
            y: position.y / 100,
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
    setProjectMessage("PDF added to the plan. Save the project to keep it.");
  }

  function changePagePlacements(next: PlacementV1[]) {
    if (!selectedPage || layoutLocked) return;
    setProject(current => ({
      ...current,
      placements: [
        ...current.placements.filter(item => item.pageId !== selectedPage.id),
        ...next.filter(item => item.pageId === selectedPage.id),
      ],
    }));
    const positions = new Map(next.filter(p => p.target.kind === "fixture").map(p => [p.target.id, p]));
    onChange(fixtures.map(fixture => {
      const placement = positions.get(fixture.id);
      return placement ? { ...fixture, x: Math.round(placement.x * 100), y: Math.round(placement.y * 100) } : fixture;
    }));
  }

  const placedTargets = new Set(project.placements.map(item => `${item.target.kind}:${item.target.id}`));
  const hasUnplaced = selectedPage && (
    project.fixtures.some(f => !hiddenFixtureIds.has(f.id) && !placedTargets.has(`fixture:${f.id}`)) ||
    project.devices.some(d => !placedTargets.has(`device:${d.id}`))
  );

  function placeTarget(kind: "fixture" | "device", point: { x: number; y: number }, pageId: string) {
    if (layoutLocked) return;
    const targetId = kind === "fixture"
      ? project.fixtures.find(item => !hiddenFixtureIds.has(item.id) && !placedTargets.has(`fixture:${item.id}`))?.id
      : project.devices.find(item => !placedTargets.has(`device:${item.id}`))?.id;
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

  function resizeMarkers(sizes: Record<string, number>) {
    if (layoutLocked) return;
    const valid = (id: string) => Number.isInteger(sizes[id]) && sizes[id]! >= 4 && sizes[id]! <= 48;
    const next = fixtures.map(f => valid(f.id) ? { ...f, markerSize: sizes[f.id] } : f);
    if (next.some((f, i) => f !== fixtures[i])) changeFixtures(next);
    setProject(current => ({ ...current, devices: current.devices.map(d => valid(d.id) ? { ...d, markerSize: sizes[d.id] } : d) }));
  }
  function addOflProfile(profile: Profile) {
    const mode = profile.modes[0];
    if (!mode) return "Choose a fixture mode first.";
    const existing = library.find(item => item.id === profile.id);
    if (existing?.modes.some(item => item.id === mode.id)) {
      return "This mode is already in the project. Its saved definition was not changed.";
    }
    const saved = new Set(project.fixtureTypes.map(type => type.id));
    const persisted = library.filter(item =>
      saved.has(item.id) || !defaultProfiles.some(builtin => builtin.id === item.id));
    if ((!existing && persisted.length >= 512) ||
        persisted.reduce((count, item) => count + item.modes.length, 0) >= 512) {
      return "This project has reached its fixture type or mode limit.";
    }
    const next = existing
      ? library.map(item => item.id === profile.id ? { ...item, modes: [...item.modes, mode] } : item)
      : [...library, profile];
    setLibrary(next);
    syncSessionPatch(fixtures, next);
    return "Mode added. Choose it in Fixture patch, then set its universe and address.";
  }

  function addShow(show: Show, selectedFixtures: ReadonlySet<number>, mappings?: FixtureMappings) {
    const selected = { ...show, fixtures: show.fixtures.filter((_, index) => selectedFixtures.has(index)) };
    const result = importShow(selected, fixtures, library, mappings);
    setLibrary(result.profiles);
    onChange(result.fixtures);
    syncSessionPatch(result.fixtures, result.profiles);
    if (result.fixtureCount) { const id = result.fixtures.at(-1)?.id; onSelect(id ?? null); setSelectionIds(id ? [id] : []); }
    return result;
  }
  return (
    <>
      <header className="app-bar">
        <strong className="brand">Luma</strong>
        <MenuBar groups={[
          { label: "File", items: [
            { label: "New Show", run: newShow },
            { label: "Open project…", run: openProject },
            { label: "Save project…", run: saveProject },
            { label: "Export project copy…", run: () => void runFileAction(exportProject) },
          ] },
          { label: "Edit", items: [
            { label: "New node", run: () => void requestPinFor("Create node").then(ok => { if (ok) nodes.create(); }) },
            ...(project.devices.length ? [{ label: "Edit nodes", run: () => selectMarker(project.devices[0]!.id) }] : []),
            { label: "New fixture", run: () => editPatch(true) },
            { label: "Fixture library", run: () => inspect("Fixture library") },
            { label: "Edit patch", run: () => editPatch(false) },
          ] },
          { label: "Network", items: [{ label: "Network settings", run: () => inspect("Network settings") }] },
          { label: "View", items: [
            { label: showPatch ? "Hide patch editor" : "Show patch editor", run: () => setShowPatch(!showPatch) },
            { label: "Scenes & web access", run: showScenes },
            { label: previewOpen ? "Hide sACN preview" : "Show sACN preview", run: togglePreview },
            { label: "Offline nodes", run: () => inspect("Offline nodes") },
            { label: "Simulated nodes", run: () => inspect("Simulated nodes") },
            { label: "Release notes", run: () => inspect("Release notes") },
          ] },
        ]} imports={[
          { label: "PDF plan…", run: () => void runFileAction(importPdf) },
          { label: "MA2 XML / MVR / GDTF…", run: () => inspect("Show import") },
          { label: "dmXLAN…", run: () => inspect("Offline nodes") },
        ]} />
        <button className="scene-open" data-active={scenePhase !== "idle"} onClick={showScenes}>
          {scenePhase === "idle" ? "Scenes" : scenePhase}
        </button>
        <button className={highlight.armed ? "scene-open highlight-live" : "scene-open"} onClick={toggleHighlight}
          aria-pressed={highlight.armed} disabled={!native || (!highlight.armed && scenePhase !== "idle")}>
          {highlight.armed ? "Highlight LIVE — Disarm" : "Highlight"}
        </button>
        <button className="scene-open" onClick={toggleLayoutLock} aria-pressed={layoutLocked}>{layoutLocked ? "Unlock layout" : "Lock layout"}</button>
        <h1 title={project.name}>{project.name}</h1>
        <span className={dirty || unresolved ? "unsaved" : "saved"} role="status">{dirty || unresolved ? "Unsaved" : hasSavedProject ? "Saved" : "New project"}</span>
        <span role="status" className="receiver" title="Receive only · 0.0.0.0:5568">sACN {monitor.phase}</span>
      </header>
      <main className="desk">
        {nodes.drafts.size > 0 && <p role="status">Apply or discard pending node edits before saving.{" "}
          <button className="scene-open" onClick={() => selectMarker([...nodes.drafts.keys()][0]!)}>Review edits</button>
        </p>}
        {fixtureDraftCount > 0 && <p role="status">Apply or discard pending fixture edits before saving.{" "}
          <button className="scene-open" onClick={() => editPatch(false)}>Review fixture edits</button>
        </p>}
        {highlight.armed && <p role="alert">Highlight LIVE: {Math.ceil(highlight.remainingMs / 1000)} seconds remaining. Output may override the entire selected universe.</p>}
        {!highlightKnown && native && <p role="alert">Highlight status unavailable. Output state is unknown.</p>}
        {highlight.warning && <p role="alert">{highlight.warning}</p>}
        {monitor.error && <p role="alert">{monitor.error}</p>}
        {projectError && <p role="alert">{projectError}</p>}
        {projectMessage && <p role="status">{projectMessage}</p>}
        <div className={`desk-grid${showPatch ? "" : " plot-only"}`}>
          <div id="venue-plan" className="central-plan">
            {selectedPage ? (
              <PdfPlanPlot
                {...editor} onSelect={selectPlotMarker} onSelectionChange={setSelectionIds} layoutLocked={layoutLocked} onResizeMarkers={resizeMarkers} library={library} frames={monitor.frames}
                page={selectedPage}
                pages={project.pages}
                placements={project.placements}
                assets={projectAssetSourceV1}
                labels={[
                  ...project.fixtures.map(item => ({ target: { kind: "fixture" as const, id: item.id }, label: item.name })),
                  ...nodes.plotted.map(item => ({ target: { kind: "device" as const, id: item.id }, label: item.name, detail: item.detail, markerSize: item.markerSize })),
                ]}
                onPlacementsChanged={changePagePlacements}
                onPageChange={page => { onSelect(null); setSelectionIds([]); setSelectedPageId(page.id); }}
                onPlaceTarget={hasUnplaced && !layoutLocked ? placeTarget : undefined}
              />
            ) : (
              <FixturePlot key={sceneProjectGeneration} devices={nodes.plotted} onMoveDevices={updates => { if (!layoutLocked) nodes.move(updates); }} {...editor} onSelect={selectPlotMarker} onSelectionChange={setSelectionIds} layoutLocked={layoutLocked} onResizeMarkers={resizeMarkers} onChange={next => { if (!layoutLocked) changeFixtures(next); }} frames={monitor.frames} library={library} />
            )}
          </div>
          <aside hidden={!showPatch} id="patch-editor" className="side-editor" aria-label="Fixture patch and scenes">
            <div className="side-view-tabs" role="group" aria-label="Sidebar view">
              <button aria-pressed={sidebar === "patch"} onClick={() => setSidebar("patch")}>Fixture patch</button>
              <button aria-pressed={sidebar === "scenes"} onClick={showScenes}>Scenes</button>
              <button aria-pressed={previewOpen} onClick={togglePreview}>sACN preview</button>
            </div>
            <div hidden={sidebar !== "scenes"}><SceneConsole key={sceneProjectGeneration} network={network} visible={showPatch && sidebar === "scenes"} highlightArmed={highlight.armed || !highlightKnown} onNetworkSettings={() => inspect("Network settings")} onPhase={setScenePhase} onUnsavedChange={setSceneUnsaved} /></div>
            {previewOpen && <SacnPreview universe={previewUniverse} onUniverse={setPreviewUniverse}
              frames={monitor.frames} onClose={togglePreview}
              multicast={network.multicast} onMulticast={() => {}} showNetworkConfig={false}
              multicastInterface={network.multicastInterface || undefined}
              readDiagnostics={input.diagnostics} readSources={input.sources} />}
            <div hidden={sidebar !== "patch"}>
            {selectedDevice && <NodeEditor device={selectedDevice} devices={project.devices}
              draft={nodes.drafts.get(selectedDevice.id)} onDraft={value => nodes.changeDraft(selectedDevice.id, value)}
              ip={selectedDevice.offlineIp} authorize={requestPinFor}
              onApply={nodes.apply} onNew={nodes.create} onSelect={selectMarker}
              onRemove={() => nodes.remove(new Set([selectedDevice.id]))} />}
            <div hidden={!!selectedDevice}>
              <PatchedFixtureList key={`fixture-list-${sceneProjectGeneration}`} fixtures={fixtures} library={library} selectedId={selectedId}
                onSelect={selectMarker} onVisibility={setFixtureVisibility} />
              <PatchEditor key={`patch-editor-${sceneProjectGeneration}`} {...editor} library={library} onDraftCount={setFixtureDraftCount} />
            </div>
            </div>
          </aside>
        </div>
        <dialog ref={dialog} aria-label={panel} className="workflow" onClose={() => { pinRequest.current?.resolve(false); pinRequest.current = undefined; setPanel(""); setPinPurpose(""); }}>
          <div className="dialog-bar"><strong>{panel}</strong>
            <button onClick={() => { if (panel === "Verify PIN") cancelPin(); else { setPanel(""); dialog.current?.close(); } }}>Close</button>
          </div>
          {panel === "Network settings" && <NetworkPanel value={network} onSave={saveNetwork} status={highlight} onStatus={setHighlight} outputBusy={highlight.armed || !highlightKnown || scenePhase !== "idle"} />}
          {panel === "Verify PIN" && <PinDialog key={pinPurpose} purpose={pinPurpose} onVerify={verifyPin} onCancel={cancelPin} />}
          <div hidden={panel !== "Show import"}>
            {chooseShow && <ShowImportPanel key={sceneProjectGeneration} choose={chooseShow} chooseProfiles={chooseProfiles} library={library} onImport={addShow} onOpenPatch={() => { dialog.current?.close(); editPatch(true); }} />}
          </div>
          {panel === "Fixture library" && <OflPanel addProfile={addOflProfile} />}
          <div hidden={panel !== "Offline nodes"}>
            {chooseNodes && <ImportPanel key={nodes.revision} choose={chooseNodes}
              projectInventory={nodes.sources} commit={async value => { if (await requestPinFor("Change imported nodes")) return nodes.updateInventory(value); return "Node change cancelled."; }} />}
            {children}
          </div>
          <div hidden={panel !== "Simulated nodes"}>{inventory}</div>
          <div hidden={panel !== "Release notes"}>{releases}</div>
        </dialog>
      </main>
    </>
  );
}
