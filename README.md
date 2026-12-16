# Diario de macros

App web para apuntar lo que comes y calcular los macros con IA. Login con Google, datos en Supabase, despliegue en Netlify.

**La IA no se inventa los macros.** El LLM solo entiende la comida (qué alimentos y cuántos gramos); los macros salen de una base de datos nutricional real, [USDA FoodData Central](https://fdc.nal.usda.gov/) (SR Legacy, 7.793 alimentos). Un eval de 40 comidas mide cuánto mejora frente a dejar que el LLM estime los números ([resultados](eval/RESULTS.md)).

```
public/index.html                   ← la app (HTML + JS, sin build)
public/modelo.js                    ← mantenimiento estimado (regresión lineal, corre en el navegador)
public/rutina.js                    ← rutina semanal, gasto energético y objetivo del día ajustado
netlify/functions/analyze.mjs       ← POST /api/analyze (la API key nunca llega al navegador)
netlify/functions/lib/pipeline.mjs  ← extraer → buscar → elegir → calcular
netlify/functions/lib/foods.mjs     ← tabla USDA + buscador BM25 en memoria
netlify/functions/lib/llm.mjs       ← Groq (o cualquier API compatible con OpenAI) o Claude
netlify/functions/config.mjs        ← entrega al navegador la URL y la anon key de Supabase
data/foods.json                     ← tabla USDA (la genera scripts/build-foods.mjs)
eval/                               ← dataset, métricas y resultados del eval
supabase/schema.sql                 ← tablas + seguridad por usuario (RLS)
supabase/weight.sql                 ← peso diario en ayunas + vista daily_log (dataset por día)
supabase/routine.sql                ← rutina semanal, eventos de un día y perfil para el gasto
netlify.toml                        ← /api/* → funciones
```

## Semana: rutina y gasto energético

En la pestaña **Semana** apuntas tu semana tipo una vez (p. ej. lunes y miércoles gimnasio 18:00-20:00 y rugby 20:00-21:30) y los cambios de un día concreto: un partido el sábado o "este jueves no voy". Con eso la app estima lo que gastas cada día:

```
gasto = basal (Mifflin-St Jeor) × factor sin deporte + Σ (MET − 1) × kg × horas
```

Los MET salen del Compendium of Physical Activities (2024) según actividad e intensidad; se resta 1 MET porque el reposo ya está en el basal. El peso es el último pesaje de la pestaña Peso.

**Objetivo del día ajustado.** Tu objetivo de kcal se toma como la media de la semana: los días con más deporte suben y los de descanso bajan, y la semana suma lo mismo. La diferencia va a los hidratos, que es lo que pide el entreno; la proteína y la grasa no cambian. Se puede desactivar.

## Cómo calcula los macros

```
"2 huevos fritos y una tostada con aceite"
        │
1. EXTRAER (LLM)     huevo frito · 92 g · "egg whole fried"
                     pan blanco tostado · 25 g · "bread white toasted"
                     aceite de oliva · 5 g · "olive oil"
        │
2. BUSCAR (código)   BM25 sobre las 7.793 descripciones USDA → 10 candidatos por alimento
        │
3. ELEGIR (LLM)      id del candidato correcto (o null si ninguno encaja)
        │
4. CALCULAR (código) macros = valores por 100 g × gramos / 100
```

Decisiones:
- **El LLM nunca escribe un macro** cuando el alimento está en la tabla. Los LLM aciertan bien *qué* has comido, pero los números que "recuerdan" varían de una llamada a otra. Separar comprensión (LLM) de datos (tabla) hace el resultado reproducible y auditable: la app enseña de qué alimento USDA sale cada valor.
- **Ids validados.** En el paso 3 solo se acepta un id que estaba entre los candidatos de ese alimento; si el LLM se inventa uno, se descarta.
- **Respaldo marcado.** Si un alimento no está en la tabla (p. ej. jamón ibérico), se usa la estimación del LLM y la app lo muestra como "estimado por la IA".
- **USDA y no BEDCA.** BEDCA (la base española) encajaría mejor con platos españoles, pero su licencia no permite redistribuirla. USDA SR Legacy es dominio público (CC0), así que la tabla va en el repo. El LLM traduce la búsqueda al inglés.
- **BM25 en memoria, sin base de datos vectorial.** La tabla ocupa ~0,8 MB: cabe en la función y la búsqueda tarda milisegundos. Las descripciones USDA son cortas y muy literales ("Rice, white, long-grain, cooked"), así que una búsqueda léxica funciona bien y el LLM resuelve la ambigüedad al elegir entre candidatos. Producción, tests y eval usan el mismo código.
- **Coste 0 €.** Por defecto usa Groq (plan gratis). Claude sigue disponible con `ANTHROPIC_API_KEY`.

## Eval

`eval/dataset.json`: 40 comidas escritas en español (30 con gramos, 10 en unidades como "2 huevos" o "un plátano"), cada una con sus alimentos USDA de referencia. Compara dos enfoques con el mismo LLM:

- **antes**: el LLM estima los macros directamente (el prompt que usaba la app);
- **ahora**: la tubería de arriba.

Métricas: error % en kcal por comida (media y mediana), % de comidas a ±10 %, error medio en gramos de proteína/carbohidratos/grasa, y % de alimentos en los que eligió el registro USDA correcto (o uno con los mismos valores).

```bash
LLM_API_KEY=gsk_... node eval/run.mjs --mode grounded
LLM_API_KEY=gsk_... node eval/run.mjs --mode direct
node eval/report.mjs        # → eval/RESULTS.md
node eval/run.mjs --mode oracle   # sin LLM: comprueba dataset y métricas (lo corre CI)
```

También se puede lanzar desde GitHub: añade el secreto `LLM_API_KEY` en *Settings → Secrets and variables → Actions* y el workflow **Eval** sube los resultados a la rama.

Resultados: [eval/RESULTS.md](eval/RESULTS.md).

Limitaciones conocidas: platos y productos muy españoles (jamón ibérico, tortilla de patatas, chorizo) no están en USDA y caen al respaldo de la IA; el peso de las unidades ("1 plátano") lo estima el LLM.

## Peso diario en ayunas

Cada día puedes apuntar tu peso en ayunas (tarjeta **Peso en ayunas**, debajo de la semana). Va ligado al día que tengas seleccionado, así que para corregir un día anterior basta con ir a ese día. Guardar otra vez el mismo día sustituye el valor.

- **Tabla `body_weights`**: una fila por usuario y día (clave primaria `user_id, day`), peso en kg con dos decimales (20–400), RLS como el resto.
- **Vista `daily_log`**: una fila por día con `weight_kg`, `kcal`, `protein_g`, `carbs_g`, `fat_g`, `items` e `items_without_macros`. Los días sin comida apuntada tienen los macros a `null` (no es lo mismo que comer 0 kcal), y `items_without_macros` sirve para descartar días incompletos. Usa `security_invoker`, así que respeta el RLS.
- **Exportar CSV**: el botón de la tarjeta descarga esa vista entera (`diario-macros-AAAA-MM-DD.csv`). También se puede consultar en Supabase con `select * from daily_log order by day;`.

## Mantenimiento estimado

La tarjeta **Tu mantenimiento** (pestaña Peso) estima las kcal con las que tu peso se mantiene, con la misma regresión lineal que se practica en [`ml/peso_regresion.ipynb`](ml/peso_regresion.ipynb):

```
cambio_peso (media de la semana siguiente − media de esta, kg) = w · kcal_media (kcal/día) + b
mantenimiento = −b / w        kcal para un objetivo de kg/semana = (objetivo − b) / w
```

- **En el navegador, sin servidor.** `public/modelo.js` lee la vista `daily_log` (respeta el RLS) y ajusta la recta por mínimos cuadrados con la fórmula cerrada, que da lo mismo que `LinearRegression` de scikit-learn. Los datos no pasan por ninguna función ni LLM.
- **Semanas, no días.** El peso diario salta ±0,3 kg por agua y sal; con medias semanales ese ruido se cancela. Una semana vale si ya terminó, tiene ≥ 4 días con comida apuntada y ≥ 3 pesajes, y la siguiente también tiene ≥ 3 pesajes. No cuentan los días con kcal 0 o con más de 2 alimentos sin macros (kcal infravaloradas).
- **Solo cuando es fiable.** Hacen falta ≥ 6 semanas válidas, que se diferencien al menos 300 kcal entre sí, y una pendiente creíble (entre ⅓ y 3 veces la teórica de 1 kg ≈ 7.700 kcal). Si no, la tarjeta explica qué falta. Usa las 12 semanas válidas más recientes (máximo medio año), porque el mantenimiento cambia si cambia tu peso.
- **Qué enseña.** El mantenimiento, cuánto cambia tu peso por cada 100 kcal/día (frente a la teoría), el error medio dejando cada semana fuera (como un test), las kcal para bajar/subir 0,25–0,75 kg/semana y lo que predice el modelo con tu objetivo de kcal actual.

Con `ml/datos_ejemplo.csv` (mantenimiento real 2.650 kcal) la app da 2.727 kcal con sus 11 semanas, lo mismo que scikit-learn con esos datos.

## Desarrollo

```bash
npm test                          # tests (node:test, sin dependencias)
node scripts/build-foods.mjs dir  # regenera data/foods.json desde los CSV de USDA (lo hace el workflow "Build food table")
```

## Puesta en marcha (unos 20 minutos)

### 1. Supabase
1. Crea un proyecto en https://supabase.com (región: Europa).
2. **SQL Editor → New query**: pega `supabase/schema.sql` y ejecútalo. Después haz lo mismo con `supabase/storage.sql` (bucket privado para los PDF de dieta) y con `supabase/weight.sql` (peso diario).
3. **Project Settings → API**: apunta la **Project URL** y la **anon public key**.

### 2. Google (credenciales OAuth)
1. En https://console.cloud.google.com crea un proyecto.
2. **APIs y servicios → Pantalla de consentimiento OAuth**: tipo *Externo*, rellena el nombre de la app y tu correo.
3. **Credenciales → Crear credenciales → ID de cliente OAuth → Aplicación web**.
   - **URI de redirección autorizados**: `https://TU-PROYECTO.supabase.co/auth/v1/callback`
4. Copia el **Client ID** y el **Client secret**.
5. En Supabase: **Authentication → Sign In / Providers → Google**: actívalo y pega los dos valores.

### 3. LLM (gratis con Groq)
En https://console.groq.com/keys crea una API key (plan gratis). Es la variable `LLM_API_KEY`.
Para fotos hace falta un modelo con visión (`LLM_VISION_MODEL`, por defecto `qwen/qwen3.8-27b`); comprueba los disponibles en https://console.groq.com/docs/vision.

**Cuota gratis de Groq.** Cada modelo tiene su propio límite diario (unos 200k tokens/día en gpt-oss). Para estirarlo: gpt-oss razona con `reasoning_effort: low` (`LLM_REASONING_EFFORT`), los textos repetidos se responden desde una caché sin llamar al LLM, y si se agota la cuota del modelo principal la app reintenta con `LLM_FALLBACK_MODEL` (otro modelo, otra cuota). El eval solo se lanza a mano.

Si prefieres Claude, usa `ANTHROPIC_API_KEY` en su lugar (de pago; con `claude-haiku-5-5` cada cálculo cuesta muy poco).

### 4. Netlify
1. Sube esta carpeta a un repo de GitHub.
2. En Netlify: **Add new site → Import an existing project** → elige el repo. No hace falta comando de build. (Arrastrar la carpeta no sirve: así no se despliegan las funciones.)
3. **Site configuration → Environment variables**: añade `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `LLM_API_KEY` (o `ANTHROPIC_API_KEY`). El resto de opciones están en `.env.example`.
4. Redespliega (**Deploys → Trigger deploy**).

### 5. Conectar Supabase con tu dominio de Netlify
En Supabase: **Authentication → URL Configuration**:
- **Site URL**: `https://tu-app.netlify.app`
- **Redirect URLs**: añade `https://tu-app.netlify.app` y `http://localhost:8888`

Listo: abre tu URL de Netlify y entra con Google.

## Probar en local
```bash
npm i -g netlify-cli
cp .env.example .env   # y rellénalo
netlify dev            # abre http://localhost:8888
```

## Seguridad
- Cada usuario solo puede leer y escribir sus propias filas (políticas RLS en `schema.sql`). Ojo: si quitas RLS, cualquiera con la anon key podría leer los datos de todos.
- `/api/analyze` comprueba el token de Supabase antes de llamar al LLM, así que solo los usuarios con sesión pueden gastar tu crédito o tu cuota. Si abres la app a mucha gente, añade un límite diario por usuario.
- Las fotos se reducen a 1024 px en el navegador antes de enviarse y no se guardan.

## Datos

`data/foods.json` es USDA FoodData Central, SR Legacy (abril 2018), de dominio público (CC0). Fuente: U.S. Department of Agriculture, Agricultural Research Service, FoodData Central, fdc.nal.usda.gov.
