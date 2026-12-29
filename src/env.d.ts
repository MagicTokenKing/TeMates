import type { TematesApi } from '../shared/types';

declare global {
  interface Window {
    temates: TematesApi;
  }
}

export {};
