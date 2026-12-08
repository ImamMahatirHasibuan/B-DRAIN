import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock Recharts agar grafik tidak memicu warning ukuran container di jsdom
vi.mock('recharts', () => {
  const Stub = ({ children }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Stub,
    BarChart: Stub,
    Bar: Stub,
    Cell: Stub,
    CartesianGrid: Stub,
    PieChart: Stub,
    Pie: Stub,
    Tooltip: Stub,
    Legend: Stub,
    XAxis: Stub,
    YAxis: Stub,
    LabelList: Stub,
    RadarChart: Stub,
    Radar: Stub,
    PolarGrid: Stub,
    PolarAngleAxis: Stub,
    PolarRadiusAxis: Stub,
  };
});

vi.mock('@geoman-io/leaflet-geoman-free', () => ({}));
vi.mock('@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css', () => ({}));
vi.mock('leaflet/dist/leaflet.css', () => ({}));

// Harness mock react-leaflet yang mereplikasi perilaku interaktivitas Leaflet:
// - Menyimpan handler click peta dari useMapEvents dan closePopup() dari useMap.
// - Memanggil onEachFeature saat GeoJSON mount/remount dan mencatat status interactive & bindPopup.
// - Saat pengguna mengklik sebuah GeoJSON/Marker:
//   - Jika interactive !== false dan memiliki popup, membuka popup (mengambil alih klik seperti Leaflet).
//   - Jika interactive === false, klik menembus langsung ke handler click peta (MapClickHandler).
const leafletTestState = {
  mapClickHandlers: [],
  closePopupCalls: 0,
  openPopupHtml: null,
  geoJsonMounts: [],
  reset() {
    this.mapClickHandlers = [];
    this.closePopupCalls = 0;
    this.openPopupHtml = null;
    this.geoJsonMounts = [];
  },
  fireMapClick(latlng) {
    for (const fn of [...this.mapClickHandlers]) {
      fn({ latlng });
    }
  },
};

vi.mock('react-leaflet', () => {
  const mockMap = {
    closePopup: () => {
      leafletTestState.closePopupCalls += 1;
      leafletTestState.openPopupHtml = null;
    },
    pm: { addControls: vi.fn() },
  };

  const MapContainer = ({ children, style }) => (
    <div data-testid="mock-map-container" data-cursor={style?.cursor || ''}>
      {children}
    </div>
  );

  const TileLayer = () => null;
  const LayersControl = ({ children }) => <div>{children}</div>;
  const useMap = () => mockMap;

  const useMapEvents = (handlers) => {
    const handlersRef = React.useRef(handlers);
    React.useEffect(() => {
      handlersRef.current = handlers;
    });
    React.useEffect(() => {
      const listener = (evt) => handlersRef.current?.click?.(evt);
      leafletTestState.mapClickHandlers.push(listener);
      return () => {
        leafletTestState.mapClickHandlers = leafletTestState.mapClickHandlers.filter((h) => h !== listener);
      };
    }, []);
    return mockMap;
  };

  const GeoJSON = ({ data, interactive = true, onEachFeature }) => {
    const boundPopupsRef = React.useRef([]);

    React.useEffect(() => {
      const popups = [];
      if (onEachFeature && data?.features) {
        for (const feat of data.features) {
          const fakeLayer = {
            bindPopup: (html) => {
              popups.push({ feature: feat, html });
            },
            on: vi.fn(),
            setStyle: vi.fn(),
          };
          onEachFeature(feat, fakeLayer);
        }
      }
      boundPopupsRef.current = popups;
      leafletTestState.geoJsonMounts.push({
        interactive,
        popupCount: popups.length,
        firstLabel: data?.features?.[0]?.properties?.NAMOBJ || data?.features?.[0]?.properties?.name || '',
      });
    }, [data, interactive, onEachFeature]);

    const firstFeature = data?.features?.[0];
    const testId = firstFeature?.properties?.NAMOBJ
      ? `geojson-${firstFeature.properties.NAMOBJ}`
      : 'geojson-layer';

    return (
      <div
        data-testid={testId}
        data-interactive={String(interactive)}
        onClick={() => {
          if (interactive && boundPopupsRef.current.length > 0) {
            leafletTestState.openPopupHtml = boundPopupsRef.current[0].html;
            return;
          }
          // Saat interactive=false, klik menembus ke peta pada koordinat poligon Jatimakmur
          leafletTestState.fireMapClick({ lat: -6.2796, lng: 106.9248 });
        }}
      />
    );
  };

  const Marker = ({ interactive = true, eventHandlers, children, position }) => (
    <div
      data-testid={`flood-marker-${position?.[0]}-${position?.[1]}`}
      data-interactive={String(interactive)}
      onClick={() => {
        if (interactive) {
          eventHandlers?.click?.();
          leafletTestState.openPopupHtml = 'Titik Rawan Banjir Popup';
          return;
        }
        leafletTestState.fireMapClick({ lat: position[0], lng: position[1] });
      }}
    >
      {children}
    </div>
  );

  const Circle = ({ interactive = true, children }) => (
    <div data-testid="buffer-circle" data-interactive={String(interactive)}>{children}</div>
  );
  const Polyline = ({ interactive = true, children }) => (
    <div data-testid="proximity-line" data-interactive={String(interactive)}>{children}</div>
  );
  const CircleMarker = ({ interactive = true, children }) => (
    <div data-testid="circle-marker" data-interactive={String(interactive)}>{children}</div>
  );
  const Popup = ({ children }) => <div data-testid="leaflet-popup">{children}</div>;

  return {
    MapContainer,
    TileLayer,
    GeoJSON,
    Marker,
    Popup,
    Circle,
    CircleMarker,
    Polyline,
    useMap,
    LayersControl,
    useMapEvents,
  };
});

import MapDashboard from './MapDashboard';

// Fixture data spasial realistis untuk Kelurahan Jatimakmur (Kec. Pondok Gede, Kota Bekasi)
const JATIMAKMUR_POLYGON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        NAMOBJ: 'Jatimakmur',
        LCODE: 'BA0020',
        WADMKC: 'Pondok Gede',
        WADMKK: 'Kota Bekasi',
        WADMPR: 'Jawa Barat',
        kelurahan_id: 'KEL_JATIMAKMUR',
        kelurahan: 'Jatimakmur',
        kecamatan: 'Pondok Gede',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [106.91, -6.29],
            [106.94, -6.29],
            [106.94, -6.26],
            [106.91, -6.26],
            [106.91, -6.29],
          ],
        ],
      },
    },
  ],
};

const FLOOD_POINTS_GEOJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        id: 19,
        kecamatan: 'PONDOKGEDE',
        nama_kecamatan: 'PONDOKGEDE',
        jumlah_titik_banjir: 12,
        tahun: 2021,
        severity: 'medium',
      },
      geometry: {
        type: 'Point',
        coordinates: [106.9248, -6.2796],
      },
    },
  ],
};

const KELURAHAN_FEATURES_JSON = {
  kelurahan: [
    {
      kelurahan_id: 'KEL_JATIMAKMUR',
      kelurahan: 'Jatimakmur',
      kecamatan: 'Pondok Gede',
      wadmkk: 'Kota Bekasi',
      n_points: 1,
      has_flood_label: true,
      jumlah_titik_akumulasi: 12,
      centroid_lat: -6.2796,
      centroid_lng: 106.9248,
      features: {
        shape_area: 3701241.64,
        shape_leng: 9060.78,
        compactness: 0.5665,
        elev_mean: 25.0,
        elev_min: 18.75,
        sungai_density: 0.000732,
        dist_to_river: 609.79,
        pct_pemukiman: 0.6704,
        pct_sawah: 0.0113,
      },
    },
  ],
  flood_points_audit: [
    {
      id: 19,
      kelurahan_spasial: 'Jatimakmur',
      kecamatan_spasial: 'Pondok Gede',
      status_kecamatan: 'sesuai',
      perlu_diperiksa: false,
    },
  ],
};

const DRAINAGE_GEOJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { NAMOBJ: 'Kali Bekasi', REMARK: 'Sungai' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [106.92, -6.28],
          [106.93, -6.27],
        ],
      },
    },
  ],
};

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

const createFetchMock = () =>
  vi.fn(async (url, options = {}) => {
    const u = String(url);
    const okJson = (payload) => ({ ok: true, status: 200, json: async () => payload });

    if (u.includes('/data/data_banjir.geojson')) return okJson(FLOOD_POINTS_GEOJSON);
    if (u.includes('/data/sebaran-rumah-sakit-jawa-barat.geojson')) return okJson(EMPTY_FC);
    if (u.includes('/data/export.geojson')) return okJson(DRAINAGE_GEOJSON);
    if (u.includes('/data/delineasi-indeks-risiko-banjir.geojson')) return okJson(EMPTY_FC);
    if (u.includes('/data/kelurahan_kota_bekasi_48.geojson')) return okJson(JATIMAKMUR_POLYGON);
    if (u.includes('/data/kelurahan_features_48.json')) return okJson(KELURAHAN_FEATURES_JSON);
    if (u.includes('ADMINISTRASIDESA_AR_25K')) return okJson(JATIMAKMUR_POLYGON);
    if (u.includes('/api/health')) {
      return okJson({
        status: 'ok',
        model_loaded: true,
        model_name: 'Random Forest',
        model_version: 'rf-logo-bekasi-v2',
        training_samples: 33,
      });
    }
    if (u.includes('/api/model/info')) {
      return okJson({ model_name: 'Random Forest', model_version: 'rf-logo-bekasi-v2' });
    }
    if (u.includes('/api/predict') && options.method === 'POST') {
      return okJson({
        success: true,
        kelurahan_id: 'KEL_JATIMAKMUR',
        kelurahan_name: 'Jatimakmur',
        kelurahan: 'Jatimakmur',
        kecamatan: 'Pondok Gede',
        predicted_class: 'sedang',
        risk_score: 68.4,
        confidence: 79.0,
        probabilities: { sedang: 0.79, tinggi: 0.21 },
        model_version: 'rf-logo-bekasi-v2',
        status_validasi: 'PROTOTIPE — BELUM TERVALIDASI',
      });
    }
    return okJson(EMPTY_FC);
  });

describe('MapDashboard — Konflik Klik Layer Batas Administrasi pada Tab Risiko', () => {
  beforeEach(() => {
    leafletTestState.reset();
    vi.stubGlobal('fetch', createFetchMock());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const renderLoadedDashboard = async () => {
    render(<MapDashboard onBack={() => {}} />);
    await waitFor(() => {
      expect(screen.getByTestId('mock-map-container')).toBeInTheDocument();
      expect(screen.getByTestId('geojson-Jatimakmur')).toBeInTheDocument();
    });
  };

  it('Skenario 1 & 2: Popup batas administrasi berfungsi normal di luar mode pemilihan Risiko', async () => {
    const user = userEvent.setup();
    await renderLoadedDashboard();

    // Skenario 1: Kondisi awal (Layer Management belum dibuka) -> klik polygon membuka popup administrasi
    const adminLayer = screen.getByTestId('geojson-Jatimakmur');
    expect(adminLayer).toHaveAttribute('data-interactive', 'true');
    fireEvent.click(adminLayer);
    expect(leafletTestState.openPopupHtml).toContain('Batas Desa/Kelurahan');
    expect(leafletTestState.openPopupHtml).toContain('Jatimakmur');
    expect(leafletTestState.openPopupHtml).toContain('BA0020');
    expect(leafletTestState.openPopupHtml).toContain('Pondok Gede');

    // Skenario 2: Buka Layer Management dan aktifkan Sungai Utama, masih di luar mode Risiko -> popup tetap bekerja
    leafletTestState.openPopupHtml = null;
    await user.click(screen.getByRole('button', { name: /Layers/i }));
    const drainageCheckbox = screen.getByLabelText(/Sungai Utama/i);
    await user.click(drainageCheckbox);

    const adminLayerAfter = screen.getByTestId('geojson-Jatimakmur');
    expect(adminLayerAfter).toHaveAttribute('data-interactive', 'true');
    fireEvent.click(adminLayerAfter);
    expect(leafletTestState.openPopupHtml).toContain('Batas Desa/Kelurahan');
  });

  it('Skenario 3, 4, 5, 6 & 10: Memilih kelurahan pada mode Risiko memprioritaskan pemilihan lokasi (tanpa popup administrasi) lalu analisis risiko berjalan', async () => {
    const user = userEvent.setup();
    await renderLoadedDashboard();

    // Buka Layer Management (Titik Rawan Banjir aktif default) lalu pindah ke tab Risiko (Skenario 3)
    await user.click(screen.getByRole('button', { name: /Layers/i }));
    await user.click(screen.getByRole('button', { name: /Risiko/i }));

    // Sebelum mode pilih lokasi aktif, layer batas administrasi tetap interaktif normal
    expect(screen.getByTestId('geojson-Jatimakmur')).toHaveAttribute('data-interactive', 'true');

    // Simulasi popup administrasi sempat terbuka sebelum klik "Tentukan lokasi pada peta"
    fireEvent.click(screen.getByTestId('geojson-Jatimakmur'));
    expect(leafletTestState.openPopupHtml).toContain('Batas Desa/Kelurahan');

    // Aktifkan mode pemilihan lokasi Risiko
    await user.click(screen.getByRole('button', { name: /Tentukan lokasi pada peta/i }));
    expect(leafletTestState.closePopupCalls).toBeGreaterThanOrEqual(1);
    expect(leafletTestState.openPopupHtml).toBeNull();
    expect(screen.getByTestId('mock-map-container')).toHaveAttribute('data-cursor', 'crosshair');

    // Skenario 4 & 6: Polygon batas administrasi tetap terlihat namun non-interaktif; klik memilih Jatimakmur tanpa popup administrasi
    const adminLayerPick = screen.getByTestId('geojson-Jatimakmur');
    expect(adminLayerPick).toHaveAttribute('data-interactive', 'false');
    // Skenario 5: Marker Titik Rawan Banjir juga non-interaktif selama mode pilih lokasi aktif
    const floodMarkerPick = screen.getByTestId('flood-marker--6.2796-106.9248');
    expect(floodMarkerPick).toHaveAttribute('data-interactive', 'false');

    fireEvent.click(adminLayerPick);
    expect(leafletTestState.openPopupHtml).toBeNull();
    expect(await screen.findByText(/Kelurahan Jatimakmur \(Kec\. Pondok Gede\)/i)).toBeInTheDocument();

    // Setelah lokasi terpilih, pick mode otomatis nonaktif dan interaktivitas kembali normal
    expect(screen.getByTestId('geojson-Jatimakmur')).toHaveAttribute('data-interactive', 'true');

    // Uji ulang Skenario 5: klik tepat di atas marker Titik Rawan Banjir saat mode pick aktif juga memilih Jatimakmur
    await user.click(screen.getByRole('button', { name: /Tentukan lokasi pada peta/i }));
    fireEvent.click(screen.getByTestId('flood-marker--6.2796-106.9248'));
    expect(leafletTestState.openPopupHtml).toBeNull();
    expect(await screen.findByText(/Kelurahan Jatimakmur \(Kec\. Pondok Gede\)/i)).toBeInTheDocument();

    // Skenario 10: Jalankan Analisis Risiko Kelurahan setelah memilih lokasi
    await user.click(screen.getByRole('button', { name: /Analisis Risiko Kelurahan/i }));
    expect(await screen.findByText(/68\.4\/100/i)).toBeInTheDocument();
  });

  it('Skenario 7, 8 & 9: Membatalkan pick mode, pindah tab berulang, dan toggle layer tidak meninggalkan konflik atau listener ganda', async () => {
    const user = userEvent.setup();
    await renderLoadedDashboard();

    await user.click(screen.getByRole('button', { name: /Risiko/i }));
    await user.click(screen.getByRole('button', { name: /Tentukan lokasi pada peta/i }));
    expect(screen.getByTestId('geojson-Jatimakmur')).toHaveAttribute('data-interactive', 'false');

    // Skenario 7: Batalkan mode pemilihan lokasi -> popup administrasi kembali berfungsi
    await user.click(screen.getByRole('button', { name: /Klik titik di dalam poligon Kota Bekasi/i }));
    expect(screen.getByTestId('geojson-Jatimakmur')).toHaveAttribute('data-interactive', 'true');
    fireEvent.click(screen.getByTestId('geojson-Jatimakmur'));
    expect(leafletTestState.openPopupHtml).toContain('Batas Desa/Kelurahan');

    // Skenario 8: Aktifkan pick mode lalu pindah tab berulang -> pick mode otomatis direset & listener tetap tunggal
    await user.click(screen.getByRole('button', { name: /Tentukan lokasi pada peta/i }));
    expect(screen.getByTestId('geojson-Jatimakmur')).toHaveAttribute('data-interactive', 'false');

    await user.click(screen.getByRole('button', { name: /Overview/i }));
    expect(screen.getByTestId('geojson-Jatimakmur')).toHaveAttribute('data-interactive', 'true');
    await user.click(screen.getByRole('button', { name: /Layers/i }));
    await user.click(screen.getByRole('button', { name: /Risiko/i }));
    // Saat kembali ke tab Risiko, pick mode tidak tertinggal aktif
    expect(screen.getByRole('button', { name: /Tentukan lokasi pada peta/i })).toBeInTheDocument();
    expect(leafletTestState.mapClickHandlers).toHaveLength(1);

    // Skenario 9: Toggle beberapa layer di Layer Management lalu uji pick mode kembali
    await user.click(screen.getByRole('button', { name: /Layers/i }));
    const drainageCheckbox = screen.getByLabelText(/Sungai Utama/i);
    await user.click(drainageCheckbox);
    await user.click(screen.getByRole('button', { name: /Risiko/i }));
    await user.click(screen.getByRole('button', { name: /Tentukan lokasi pada peta/i }));
    expect(screen.getByTestId('geojson-Jatimakmur')).toHaveAttribute('data-interactive', 'false');
    expect(screen.getByTestId('geojson-Kali Bekasi')).toHaveAttribute('data-interactive', 'false');
  });
});
