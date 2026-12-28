document.addEventListener("DOMContentLoaded", () => {
  const nazwaPlikuSpan = document.querySelector("#nazwaPliku");

  const wyborProduktuSelect = document.querySelector("#wyborProduktu");
  const masaIstniejacyInput = document.querySelector("#masaIstniejacy");
  const btnSprawdzIstniejacy = document.querySelector("#btnSprawdzIstniejacy");

  const nazwaNowyInput = document.querySelector("#nazwaNowy");
  const masaNowyInput = document.querySelector("#masaNowy");
  const btnDodajNowy = document.querySelector("#btnDodajNowy");

  const masaCzujnikaEl = document.querySelector("#masaCzujnik");
  const wynikEl = document.querySelector("#wynik");
  const listaProduktowEl = document.querySelector("#listaProduktow");

  const CHANNEL_ID = "3630832";
  const TRYB_ZDALNY = location.hostname.endsWith("github.io");

  const url = TRYB_ZDALNY
    ? `https://api.thingspeak.com/channels/${CHANNEL_ID}/feeds/last.json`
    : "/api/odczyt";
  const interwalMs = TRYB_ZDALNY ? 15000 : 1500;
  const timeoutMs = TRYB_ZDALNY ? 5000 : 1200;

  const progAlertu = 10; // %
  const progPowrotu = 11; // % (histereza przeciw miganiu kółka)

  let timerId = null;
  let odczytWTrakcie = false;
  let ostatniAlert = null;
  let produkty = [];
  let aktualnyProdukt = null;

  function normalizujNazwe(nazwa) {
    return nazwa.trim().toLowerCase().replace(/\s+/g, " ");
  }

  function parsujMase(raw) {
    return Number(String(raw).trim().replace(",", "."));
  }

  function obliczAlert(procent, poprzedniAlert = null) {
    if (!Number.isFinite(procent)) return false;
    if (poprzedniAlert === true) return procent <= progPowrotu;
    return procent < progAlertu;
  }

  function parsujCsvProduktow(text) {
    const linie = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (linie.length === 0) return [];

    const separator = linie[0].includes(";") ? ";" : ",";
    const startIdx = /nazwa/i.test(linie[0]) ? 1 : 0;

    return linie
      .slice(startIdx)
      .map((line) => {
        const [nazwa, masa] = line.split(separator);
        return {
          nazwa: (nazwa || "").trim(),
          masa: (masa || "").trim()
        };
      })
      .filter((p) => p.nazwa && Number.isFinite(parsujMase(p.masa)));
  }

  async function pobierzProduktyZSerwera() {
    if (TRYB_ZDALNY) {
      const res = await fetch("./Zeszyt1.csv", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await res.text();
      produkty = parsujCsvProduktow(text);
      if (nazwaPlikuSpan) {
        nazwaPlikuSpan.textContent = "Nazwa pliku z listą produktów: Zeszyt1.csv (zdalnie)";
      }
      uzupelnijListeProduktow();
      return;
    }

    const res = await fetch("/api/produkty", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    produkty = Array.isArray(data.produkty) ? data.produkty : [];
    if (nazwaPlikuSpan) {
      nazwaPlikuSpan.textContent = `Nazwa pliku z listą produktów: ${data.plik || "Zeszyt1.csv"}`;
    }
    uzupelnijListeProduktow();
  }

  async function zapiszProduktNaSerwerze(nazwa, masa) {
    if (TRYB_ZDALNY) {
      const idx = produkty.findIndex((p) => normalizujNazwe(p.nazwa) === normalizujNazwe(nazwa));
      if (idx !== -1) {
        produkty[idx] = { ...produkty[idx], nazwa, masa };
      } else {
        produkty.push({ nazwa, masa });
      }
      return;
    }

    const res = await fetch("/api/produkty", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nazwa, masa })
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    if (Array.isArray(data.produkty)) {
      produkty = data.produkty;
    }
  }

  function uzupelnijListeProduktow(wybranaNazwa = "") {
    if (!wyborProduktuSelect) return;

    wyborProduktuSelect.innerHTML = "";

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = produkty.length
      ? "-- Wybierz produkt --"
      : "-- Brak produktów w CSV --";
    wyborProduktuSelect.appendChild(placeholder);

    for (const p of produkty) {
      const option = document.createElement("option");
      option.value = p.nazwa;
      option.textContent = `${p.nazwa} (${p.masa} g)`;
      if (normalizujNazwe(p.nazwa) === normalizujNazwe(wybranaNazwa)) {
        option.selected = true;
      }
      wyborProduktuSelect.appendChild(option);
    }

    const maProdukty = produkty.length > 0;
    wyborProduktuSelect.disabled = !maProdukty;
    if (masaIstniejacyInput) {
      masaIstniejacyInput.disabled = !maProdukty || !wyborProduktuSelect.value;
    }
    if (btnSprawdzIstniejacy) {
      btnSprawdzIstniejacy.disabled = !maProdukty || !wyborProduktuSelect.value;
    }
  }

  function utworzKafelekProduktu(produkt) {
    const kafelek = document.createElement("div");
    kafelek.className = "kafelek-produktu";

    const nazwaEl = document.createElement("div");
    nazwaEl.className = "nazwa-produktu";
    nazwaEl.textContent = produkt.nazwa;

    const zbiornikImg = document.createElement("img");
    zbiornikImg.src = "zbiornik.svg";
    zbiornikImg.alt = produkt.nazwa;
    zbiornikImg.width = 80;
    zbiornikImg.height = 110;

    const statusImg = document.createElement("img");
    statusImg.src = produkt.isAlert ? "przycisk_red.svg" : "przycisk_green.svg";
    statusImg.alt = produkt.isAlert
      ? "Poniżej 10 % produktu"
      : "Wystarczająca ilość produktu";
    statusImg.width = 39;
    statusImg.height = 38;

    kafelek.appendChild(nazwaEl);
    kafelek.appendChild(zbiornikImg);
    kafelek.appendChild(statusImg);

    return kafelek;
  }

  function render() {
    if (!listaProduktowEl) return;
    listaProduktowEl.innerHTML = "";

    if (aktualnyProdukt) {
      listaProduktowEl.appendChild(utworzKafelekProduktu(aktualnyProdukt));
    }
  }

  async function odczytajCzujnikIOblicz(nazwa, masaNetto, poprzedniAlert = null) {
    if (masaCzujnikaEl) {
      masaCzujnikaEl.textContent = TRYB_ZDALNY
        ? "Odczyt z ThingSpeak: sprawdzam..."
        : "Odczyt z ESP8266: sprawdzam...";
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        cache: "no-store",
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const wartoscText = TRYB_ZDALNY
        ? (await res.json()).field1
        : await res.text();
      const masaZCzujnika = parsujMase(wartoscText);

      if (!Number.isFinite(masaZCzujnika)) {
        throw new Error(`Niepoprawna wartość: "${String(wartoscText ?? "").trim()}"`);
      }

      if (masaCzujnikaEl) {
        masaCzujnikaEl.textContent = `Masa z czujnika: ${masaZCzujnika} g`;
      }

      const procent = (masaZCzujnika / masaNetto) * 100;
      const isAlert = obliczAlert(procent, poprzedniAlert);

      if (wynikEl) {
        wynikEl.textContent = `${nazwa}: ${procent.toFixed(1)}% (${
          isAlert ? "PONIŻEJ 10%" : "OK"
        })`;
      }

      return { ok: true, isAlert, masaZCzujnika };
    } catch (err) {
      const powod = err.name === "AbortError" ? "przekroczono czas" : err.message;
      const zrodlo = TRYB_ZDALNY ? "ThingSpeak" : "ESP8266";
      if (masaCzujnikaEl) {
        masaCzujnikaEl.textContent = `Odczyt z ${zrodlo}: błąd`;
      }
      if (wynikEl) {
        wynikEl.textContent = `Błąd odczytu z ${zrodlo}: ${powod}`;
      }
      return { ok: false, isAlert: false, masaZCzujnika: null };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async function odswiezAktualnyProdukt() {
    if (!aktualnyProdukt || odczytWTrakcie) return;
    odczytWTrakcie = true;

    try {
      const masaNetto = parsujMase(aktualnyProdukt.masa);
      if (!Number.isFinite(masaNetto) || masaNetto <= 0) return;

      const odczyt = await odczytajCzujnikIOblicz(
        aktualnyProdukt.nazwa,
        masaNetto,
        ostatniAlert
      );
      if (!odczyt.ok) return;

      ostatniAlert = odczyt.isAlert;

      aktualnyProdukt = {
        ...aktualnyProdukt,
        isAlert: odczyt.isAlert
      };

      const idx = produkty.findIndex(
        (p) => normalizujNazwe(p.nazwa) === normalizujNazwe(aktualnyProdukt.nazwa)
      );
      if (idx !== -1) {
        produkty[idx].isAlert = odczyt.isAlert;
      }

      render();
    } finally {
      odczytWTrakcie = false;
    }
  }

  function uruchomMonitoringNaZywo() {
    if (timerId !== null) return;
    timerId = setInterval(() => {
      odswiezAktualnyProdukt();
    }, interwalMs);
  }

  function zatrzymajMonitoringNaZywo() {
    if (timerId === null) return;
    clearInterval(timerId);
    timerId = null;
  }

  wyborProduktuSelect?.addEventListener("change", () => {
    const wybrana = wyborProduktuSelect.value;
    const rekord = produkty.find(
      (p) => normalizujNazwe(p.nazwa) === normalizujNazwe(wybrana)
    );

    if (!rekord) {
      if (masaIstniejacyInput) {
        masaIstniejacyInput.value = "";
        masaIstniejacyInput.disabled = true;
      }
      if (btnSprawdzIstniejacy) btnSprawdzIstniejacy.disabled = true;
      return;
    }

    if (masaIstniejacyInput) {
      masaIstniejacyInput.value = rekord.masa;
      masaIstniejacyInput.disabled = false;
    }
    if (btnSprawdzIstniejacy) btnSprawdzIstniejacy.disabled = false;
  });

  masaIstniejacyInput?.addEventListener("change", async () => {
    const wybrana = wyborProduktuSelect?.value ?? "";
    const masaRaw = masaIstniejacyInput.value.trim();
    const masaNetto = parsujMase(masaRaw);

    if (!wybrana || !Number.isFinite(masaNetto) || masaNetto <= 0) return;

    const idx = produkty.findIndex(
      (p) => normalizujNazwe(p.nazwa) === normalizujNazwe(wybrana)
    );
    if (idx === -1) return;

    try {
      await zapiszProduktNaSerwerze(produkty[idx].nazwa, masaRaw);
      if (
        aktualnyProdukt &&
        normalizujNazwe(aktualnyProdukt.nazwa) === normalizujNazwe(wybrana)
      ) {
        aktualnyProdukt.masa = masaRaw;
      }
      uzupelnijListeProduktow(wybrana);
    } catch (err) {
      if (wynikEl) wynikEl.textContent = `Błąd zapisu CSV: ${err.message}`;
    }
  });

  btnSprawdzIstniejacy?.addEventListener("click", async () => {
    const wybrana = wyborProduktuSelect?.value ?? "";
    const masaRaw = masaIstniejacyInput?.value.trim() ?? "";
    const masaNetto = parsujMase(masaRaw);

    if (!wybrana) {
      if (wynikEl) wynikEl.textContent = "Wybierz produkt z listy.";
      return;
    }
    if (!Number.isFinite(masaNetto) || masaNetto <= 0) {
      if (wynikEl) wynikEl.textContent = "Podaj poprawną masę netto większą od 0.";
      return;
    }

    const idx = produkty.findIndex(
      (p) => normalizujNazwe(p.nazwa) === normalizujNazwe(wybrana)
    );
    if (idx === -1) return;

    const odczyt = await odczytajCzujnikIOblicz(produkty[idx].nazwa, masaNetto, null);

    try {
      await zapiszProduktNaSerwerze(produkty[idx].nazwa, masaRaw);
    } catch (err) {
      if (wynikEl) wynikEl.textContent = `Błąd zapisu CSV: ${err.message}`;
    }

    const aktualnyIdx = produkty.findIndex(
      (p) => normalizujNazwe(p.nazwa) === normalizujNazwe(wybrana)
    );
    if (aktualnyIdx !== -1) {
      produkty[aktualnyIdx].masa = masaRaw;
      produkty[aktualnyIdx].isAlert = odczyt.ok ? odczyt.isAlert : false;
      aktualnyProdukt = { ...produkty[aktualnyIdx] };
    } else {
      aktualnyProdukt = {
        nazwa: wybrana,
        masa: masaRaw,
        isAlert: odczyt.ok ? odczyt.isAlert : false
      };
    }

    ostatniAlert = odczyt.ok ? odczyt.isAlert : null;
    uzupelnijListeProduktow(wybrana);
    render();
    uruchomMonitoringNaZywo();
  });

  btnDodajNowy?.addEventListener("click", async () => {
    const nazwa = nazwaNowyInput?.value.trim() ?? "";
    const masaRaw = masaNowyInput?.value.trim() ?? "";
    const masaNetto = parsujMase(masaRaw);

    if (!nazwa) {
      if (wynikEl) wynikEl.textContent = "Podaj nazwę nowego produktu.";
      return;
    }
    if (!Number.isFinite(masaNetto) || masaNetto <= 0) {
      if (wynikEl) wynikEl.textContent = "Podaj poprawną masę netto większą od 0.";
      return;
    }

    const odczyt = await odczytajCzujnikIOblicz(nazwa, masaNetto, null);

    try {
      await zapiszProduktNaSerwerze(nazwa, masaRaw);
    } catch (err) {
      if (wynikEl) wynikEl.textContent = `Błąd zapisu CSV: ${err.message}`;
      return;
    }

    const klucz = normalizujNazwe(nazwa);
    const idx = produkty.findIndex((p) => normalizujNazwe(p.nazwa) === klucz);
    const isAlert = odczyt.ok ? odczyt.isAlert : false;

    if (idx !== -1) {
      produkty[idx].isAlert = isAlert;
      aktualnyProdukt = { ...produkty[idx] };
    } else {
      aktualnyProdukt = { nazwa, masa: masaRaw, isAlert };
    }

    ostatniAlert = odczyt.ok ? odczyt.isAlert : null;
    uzupelnijListeProduktow(nazwa);

    if (masaIstniejacyInput) {
      masaIstniejacyInput.value = masaRaw;
      masaIstniejacyInput.disabled = false;
    }
    if (btnSprawdzIstniejacy) {
      btnSprawdzIstniejacy.disabled = false;
    }

    render();
    uruchomMonitoringNaZywo();

    if (nazwaNowyInput) nazwaNowyInput.value = "";
    if (masaNowyInput) masaNowyInput.value = "";
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      zatrzymajMonitoringNaZywo();
    } else if (aktualnyProdukt) {
      uruchomMonitoringNaZywo();
    }
  });

  uzupelnijListeProduktow();
  render();
  pobierzProduktyZSerwera().catch((err) => {
    if (nazwaPlikuSpan) {
      nazwaPlikuSpan.textContent = `Błąd ładowania listy: ${err.message}`;
    }
  });
});
