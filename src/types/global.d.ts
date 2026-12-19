export {};

declare global {
  interface Window {
    APP_CONFIG?: {
      GOOGLE_CLIENT_ID?: string;
      GOOGLE_API_KEY?: string;
      GOOGLE_APP_ID?: string;
    };
    __lastPhotoStats?: {
      before: number;
      after: number;
      width: number;
      height: number;
      quality: number;
      type: string;
    };
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            include_granted_scopes?: boolean;
            callback: (response: {
              access_token?: string;
              error?: string;
              expires_in?: number;
              scope?: string;
            }) => void;
          }) => { requestAccessToken: (options: { prompt: "" | "consent" | "select_account"; hint?: string; login_hint?: string }) => void };
          hasGrantedAllScopes?: (
            tokenResponse: { access_token?: string; scope?: string },
            firstScope: string,
            ...restScopes: string[]
          ) => boolean;
          revoke?: (token: string) => void;
        };
      };
      picker: {
        ViewId: { SPREADSHEETS: string; FOLDERS: string };
        Action: { PICKED: string; CANCEL: string };
        DocsView: new (viewId: string) => {
          setMimeTypes: (types: string) => unknown;
          setSelectFolderEnabled: (enabled: boolean) => unknown;
          setOwnedByMe?: (owned: boolean) => unknown;
        };
        PickerBuilder: new () => {
          setAppId: (id: string) => GooglePickerBuilder;
          setOAuthToken: (token: string) => GooglePickerBuilder;
          setDeveloperKey: (key: string) => GooglePickerBuilder;
          setTitle: (title: string) => GooglePickerBuilder;
          addView: (view: unknown) => GooglePickerBuilder;
          setCallback: (cb: (data: { action: string; docs?: { id: string }[] }) => void) => GooglePickerBuilder;
          build: () => { setVisible: (visible: boolean) => void };
        };
      };
    };
    gapi?: {
      load: (name: string, cb: () => void) => void;
    };
  }
}

interface GooglePickerBuilder {
  setAppId: (id: string) => GooglePickerBuilder;
  setOAuthToken: (token: string) => GooglePickerBuilder;
  setDeveloperKey: (key: string) => GooglePickerBuilder;
  setTitle: (title: string) => GooglePickerBuilder;
  addView: (view: unknown) => GooglePickerBuilder;
  setCallback: (cb: (data: { action: string; docs?: { id: string }[] }) => void) => GooglePickerBuilder;
  build: () => { setVisible: (visible: boolean) => void };
}
