// Dijalankan di panel web tertanam (Gemini/Grok) sebelum skrip halaman.
// Mematikan WebAuthn supaya Google tidak memunculkan jendela Windows Security (passkey / security key)
// dan langsung memakai login email + password.
const { contextBridge } = require('electron');
try {
  contextBridge.executeInMainWorld({
    func: () => {
      const deny = () => Promise.reject(new DOMException('The operation is not allowed.', 'NotAllowedError'));
      try { Object.defineProperty(window, 'PublicKeyCredential', { value: undefined, configurable: true }); } catch (e) { /* abaikan */ }
      const c = navigator.credentials;
      if (c) {
        for (const k of ['get', 'create']) {
          const orig = c[k] && c[k].bind(c);
          if (!orig) continue;
          c[k] = (o) => (o && o.publicKey ? deny() : orig(o));
        }
      }
    }
  });
} catch (e) { /* abaikan */ }
