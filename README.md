# WATHEO IoT — Sistema de Monitoreo Agrícola y Alertas de Riego

Plataforma IoT para monitoreo agronómico y alertas de riego en tiempo real mediante nodos **ESP32-CAM** (sensor ambiental **DHT11** y sensor capacitivo de **humedad de suelo**), API REST en **PHP 8+ (PDO SQL Server)** y aplicación web desacoplada.

---

## Arquitectura del Proyecto

```text
whateo-gaona/
├── frontend/                       # Aplicación Web Cliente (HTML5, CSS3, Vanilla JS)
│   ├── index.html                  # Vista principal: alertas de riego, selector de planta y KPIs
│   ├── pages/
│   │   ├── dashboard.html          # Dashboard de sensores, selector de planta y gráficas SQL Server
│   │   ├── registros.html          # Tabla de registros y bitácora (dbo.registros) + CSV
│   │   └── asistente.html          # Asistente virtual agrícola Watheo
│   ├── css/                        # Hojas de estilo modulares
│   ├── js/                         # Lógica cliente 100% conectada a SQL Server
│   └── assets/                     # Íconos e ilustraciones SVG
│
├── backend/                        # Servidor API REST (PHP 8 + PDO SQL Server)
│   ├── config/
│   │   ├── env.php                 # Cargador de variables de entorno (.env)
│   │   ├── database.php            # Conexión singleton PDO a SQL Server
│   │   ├── cors.php                # Cabeceras HTTP, CORS y respuestas JSON
│   │   └── clave_dispositivo.txt   # Clave API local del nodo IoT (excluida de Git)
│   ├── sensores/                   # Recepción y persistencia de sensores en Backend
│   │   ├── autenticacion.php       # Validación segura de X-API-Key (hash_equals)
│   │   ├── validador.php           # Sanitización y validación de rangos físicos
│   │   ├── conexion_sensor.php     # Guarda lecturas (incluyendo valor_adc) y genera alertas
│   │   └── recibir.php             # Endpoint POST para recepción de lecturas del ESP32
│   ├── api/                        # Endpoints para el Frontend
│   │   ├── monitoreo.php           # GET estado actual, alertas de riego y KPIs 24h
│   │   ├── parametros.php          # GET/POST catálogo de plantas (dbo.parametros)
│   │   ├── historial.php           # GET series históricas agrupadas (24h, 7d, 30d)
│   │   └── registros.php           # GET bitácora / tabla de registros filtrable
│   └── database/
│       ├── schema.sql              # Esquema completo SQL Server (parametros, registros, vistas, trigger)
│       └── bootstrap.php           # Inicializador idempotente de tablas auxiliares
│
├── sensores/                       # Firmware Hardware IoT (ESP32-CAM) — sin modificaciones
│   ├── platformio.ini
│   ├── watheo_sensores.ino
│   ├── include/
│   └── src/main.cpp
│
├── index.php                       # Enrutador raíz hacia /frontend/index.html
├── ingresar.php                    # Pasarela compatible con ESP32 ya programados
├── .env.example                    # Plantilla de variables de entorno
├── .htaccess                       # Protección de archivos sensibles en Apache
├── iniciar_servidor.ps1            # Arranque rápido en Windows (PowerShell)
└── iniciar_servidor.sh             # Arranque rápido en Linux / macOS
```

---

## Base de Datos (`backend/database/schema.sql`)

El script [`backend/database/schema.sql`](./backend/database/schema.sql) crea o actualiza de forma idempotente:
1. **`dbo.parametros`**: Parámetros específicos por planta para evaluación de sensores y alertas de riego:
   - **Sorgo**: Suelo `30% - 60%` | Aire `40% - 70%` | Temp `20°C - 34°C`
   - **Maíz**: Suelo `45% - 75%` | Aire `50% - 75%` | Temp `18°C - 30°C`
   - **Naranjo**: Suelo `40% - 65%` | Aire `50% - 80%` | Temp `16°C - 30°C`
   - **Caña**: Suelo `55% - 85%` | Aire `60% - 85%` | Temp `22°C - 35°C`
2. **`dbo.dispositivos`**: Nodos sensores vinculados mediante `parametro_id` a `dbo.parametros`.
3. **`dbo.telemetria_sensores`**: Lecturas crudas (`temperatura_aire`, `humedad_aire`, `humedad_tierra`, `valor_adc`) enviadas por el ESP32.
4. **`dbo.registros`** + trigger **`dbo.trg_telemetria_a_registros`**: Bitácora automática con alertas de riego (`El cultivo necesita regarse`, `Exceso de humedad: evitar riego`, `Humedad óptima`).
5. **`dbo.vista_monitoreo_riego`**: Vista consolidada en tiempo real.

---

## Endpoints de la API

- `GET /backend/api/monitoreo.php` — Estado actual, parámetros activos, alerta de riego y KPIs de las últimas 24 h.
- `GET /backend/api/parametros.php` — Catálogo de plantas (`Sorgo`, `Maíz`, `Naranjo`, `Caña`) y planta activa en SQL Server.
- `POST /backend/api/parametros.php` — Guarda la planta seleccionada para el cultivo en SQL Server.
- `GET /backend/api/historial.php?codigo_dispositivo=WATHEO-001&periodo=24h` — Series históricas (`24h`, `7d`, `30d`).
- `GET /backend/api/registros.php?limite=50&nivel_alerta=TODOS` — Consulta de la tabla `dbo.registros`.
- `POST /backend/sensores/recibir.php` (o `/ingresar.php`) — Recepción autenticada (`X-API-Key`) desde el ESP32.
