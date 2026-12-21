# QR-LINTERNAS · Iluminación centralizada

El HTML original en la raíz del repositorio sigue funcionando en GitHub Pages de forma autónoma. Este proyecto añade un servidor independiente ASP.NET Core y SignalR que sirve el panel de organización y la página sincronizada para los móviles.

## Arranque en Windows

Requisitos: SDK .NET 10, Node.js/npm y un navegador moderno. El SDK puede usarse desde PowerShell o Visual Studio compatible con .NET 10.

```powershell
cd signalr-server
npm install
npm run vendor
$env:Show__AdminKey = "<Una-clave-aleatoria-de-al-menos-24-caracteres>"
dotnet run --urls "http://localhost:5000;https://localhost:5001"
```

Para pruebas locales de desarrollo, prepara el certificado HTTPS con `dotnet dev-certs https --trust` y abre:
- Panel: https://localhost:5001/admin.html
- Asistentes: https://localhost:5001/live.html

**Desde otros móviles**, localhost no sirve. Publica el servidor en un alojamiento ASP.NET Core con HTTPS de confianza y soporte para WebSockets (o sus transportes de respaldo), por ejemplo IIS con WebSocket Protocol y un certificado público, o un servicio de alojamiento ASP.NET Core. Configura Show__AdminKey como secreto de entorno, no en Git. La URL para el QR será https://TU-DOMINIO/live.html. No se debe omitir HTTPS ni aceptar certificados no confiables en los móviles. Si se usa un proxy inverso, debe preservar WebSocket y rechazar HTTP público.

## Cómo usarlo

1. Abre el panel; conecta introduciendo la clave.
2. Los asistentes abren la URL del evento y eligen linterna o pantalla. La cámara requiere permiso; no se transmite imagen.
3. En el ordenador selecciona la entrada de audio del sistema (micrófono/line-in) o carga tu propio archivo musical local.
4. Inicia detección. La aplicación analiza ataques de graves con Web Audio y comunica pulsos por SignalR. El audio del micrófono no se reproduce ni se sube; en modo archivo, el sonido se escucha con un segundo de retraso para que los mensajes se puedan programar antes del sonido.
5. Detén la iluminación desde el panel o desde cada móvil. Una pérdida de conexión libera la cámara y requiere participación de nuevo.

El micrófono está sujeto a un retardo de detección y envío (aproximadamente 400 ms más la respuesta del hardware). El modo archivo reduce ese desfase usando un retardo de reproducción. La sincronización entre móviles usa cinco muestras de reloj y el menor tiempo de ida y vuelta; no es precisión de estudio. Los pulsos perdidos se descartan.
El servidor rechaza llamadas de administración sin clave, limita las órdenes a un pulso de 400 ms por cada 1,8 s y usa una sesión de espectáculo para descartar peticiones antiguas. No hay datos de usuarios ni capturas multimedia persistidas.

## Antes del evento

Prueba la compatibilidad Android/iOS y la latencia en 2–3 dispositivos antes de conectar al público. Verifica el alcance de red y una cantidad representativa de conexiones. Usa una instancia de servidor única; un despliegue multiinstancia necesita estado compartido y backplane de SignalR.
Para una coreografía precisa por canción, sustituir el detector de graves por un archivo de marcas temporales analizadas de la grabación real. Los efectos actuales responden al sonido, no reconstruyen el patrón exacto de golpes.
