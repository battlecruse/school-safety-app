"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { CheckAnswer, Checklist, Connection, Fault, FoundSchool, LegalItem, Location, MenuItem, Person, PhotoQuality, Settings, User } from "@/lib/types";

export type Phase = "loading" | "offline" | "welcome" | "consent" | "choose" | "setup" | "join" | "handover" | "ready";
export type Tab = "home" | "check" | "report" | "open" | "dash" | "admin";
export type ReportBoot = "menu" | "photo" | null;

export type FaultDraft = {
  locId: string;
  locType: string;
  location: string;
  field: string;
  item: string;
  etc: string;
  memo: string;
  urgent: boolean;
  due: string;
  owner: string;
  ownerEmail: string;
  method: string;
  photo?: Blob;
  stamp: string;
  fixNote?: string;
};

export type InstallPrompt = { prompt: () => Promise<void> };

export type AppModel = {
  phase: Phase;
  demo: boolean;
  busy: string | null;
  error: string | null;
  notice: string | null;
  user: User | null;
  settings: Settings | null;
  locations: Location[];
  menu: MenuItem[];
  people: Person[];
  records: Fault[];
  checklists: Checklist[];
  legal: LegalItem[];
  connection: Connection | null;
  found: FoundSchool[];
  tab: Tab;
  reportBoot: ReportBoot;
  checkerName: string;
  adminMode: boolean;
  installEvent: InstallPrompt | null;
  hasInvite: boolean;
  hasHandover: boolean;
  clearError: () => void;
  clearNotice: () => void;
  showNotice: (text: string) => void;
  login: () => Promise<void>;
  switchAccount: () => Promise<void>;
  enterDemo: (kind: "gmail" | "workspace") => Promise<void>;
  leaveDemo: () => void;
  logout: () => void;
  disconnect: () => void;
  createSchool: (schoolName: string, pin: string, office?: string, realName?: string) => Promise<void>;
  saveRealName: (name: string) => Promise<boolean>;
  linkAltAccount: (email: string, personName?: string) => Promise<boolean>;
  linkVerifiedLogin: (rowIndex: number) => Promise<boolean>;
  needsRealName: boolean;
  googleName: string;
  openFound: (school: FoundSchool) => Promise<void>;
  connectJoin: () => Promise<void>;
  runHandover: (pin: string, realName?: string) => Promise<void>;
  recopyPhotos: () => Promise<void>;
  copyReport: string | null;
  go: (phase: Phase) => void;
  setTab: (tab: Tab) => void;
  setChecker: (name: string) => void;
  enterAdmin: () => void;
  leaveAdmin: () => void;
  unlockPin: (pin: string) => Promise<boolean>;
  saveSchoolSettings: (patch: Partial<Settings>) => Promise<void>;
  saveLocation: (loc: Location, linkText?: string) => Promise<void>;
  replaceLocations: (next: Location[], audit?: { op: "placesApply"; deactivate: boolean } | { op: "replaceOwner" }) => Promise<void>;
  savePeople: (people: Person[]) => Promise<void>;
  saveLegal: (legal: LegalItem[]) => Promise<void>;
  saveMenu: (menu: MenuItem[]) => Promise<void>;
  readPhoto: (fileId: string) => Promise<Blob | null>;
  reportFolderName: string;
  saveReportFile: (blob: Blob, filename: string) => Promise<void>;
  uploadEvidence: (name: string, file: File, done: string) => Promise<boolean>;
  shareEmails: (emails: string[]) => Promise<void>;
  shareDomain: () => Promise<void>;
  saveFaults: (drafts: FaultDraft[]) => Promise<void>;
  updateFault: (id: string, patch: { status: "수리중" | "완료"; note: string; after?: Blob; stamp: string; fixNote?: string; plan?: Fault["plan"] }) => Promise<void>;
  setFaultMethod: (id: string, method: string) => Promise<void>;
  saveFixNote: (id: string, fixNote: string, plan?: Fault["plan"]) => Promise<void>;
  saveChecklist: (input: {
    locId: string;
    ym: string;
    fixNote: string;
    submit: boolean;
    answers: (CheckAnswer & { files?: Blob[] })[];
  }) => Promise<CheckAnswer[] | null>;
  trashOld: () => Promise<string>;
  install: () => Promise<void>;
  refresh: () => Promise<void>;
  updateReady: boolean;
  applyUpdate: () => Promise<void>;
};

const AppContext = createContext<AppModel | null>(null);

export function AppProvider({ value, children }: { value: AppModel; children: ReactNode }) {
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("앱 화면 밖에 있습니다.");
  return value;
}

export function useAppOptional() {
  return useContext(AppContext);
}

export function qualityOf(settings: Settings | null): PhotoQuality {
  return settings?.photoQuality === "선명하게" ? "선명하게" : "기본";
}
