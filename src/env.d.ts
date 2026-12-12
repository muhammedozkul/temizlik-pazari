/// <reference types="astro/client" />
declare namespace App {
  interface Locals {
    kullanici: import('./lib/oturum.ts').Kullanici | null;
  }
}
