/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_DEMO_ENABLED?: string
  readonly VITE_OPERATOR_NAME?: string
  readonly VITE_SUPPORT_EMAIL?: string
  readonly VITE_MODEL_PROVIDER_NAME?: string
  readonly VITE_MAP_PROVIDER_NAME?: string
  readonly VITE_ICP_NUMBER?: string
  readonly VITE_PSB_NUMBER?: string
  readonly VITE_PSB_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
