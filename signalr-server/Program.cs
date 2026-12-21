using Microsoft.AspNetCore.SignalR;
using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;

var builder = WebApplication.CreateBuilder(args);
var key = builder.Configuration["Show:AdminKey"];
if (string.IsNullOrWhiteSpace(key) || key.Length < 24)
    throw new InvalidOperationException("Configura Show__AdminKey (mínimo 24 caracteres aleatorios).");
var keyHash = SHA256.HashData(Encoding.UTF8.GetBytes(key));
builder.Services.AddSignalR(options =>
{
    options.EnableDetailedErrors = false;
    options.MaximumReceiveMessageSize = 4096;
});
builder.Services.AddSingleton<ShowState>();

var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGet("/", () => Results.Redirect("/live.html"));
app.MapGet("/api/clock", () => Results.Ok(new { unixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }));
app.MapHub<ShowHub>("/showhub");
var admin = app.MapGroup("/api/admin");
admin.AddEndpointFilter(async (context, next) =>
{
    var value = context.HttpContext.Request.Headers.Authorization.ToString();
    if (!value.StartsWith("Bearer ", StringComparison.Ordinal) ||
        !CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(value[7..])), keyHash))
        return Results.Unauthorized();
    return await next(context);
});
admin.MapGet("/status", (ShowState state) => Results.Ok(state.Status()));
admin.MapPost("/start", async (ShowState state, IHubContext<ShowHub> hub) =>
{
    var reset = state.Start();
    await hub.Clients.Group(ShowHub.Audience).SendAsync("Stop", reset.Sequence);
    return Results.Ok(reset);
});
admin.MapPost("/stop", async (ShowState state, IHubContext<ShowHub> hub) =>
{
    var sequence = state.Stop();
    await hub.Clients.Group(ShowHub.Audience).SendAsync("Stop", sequence);
    return Results.Ok(new { sequence });
});
admin.MapPost("/pulse", async (PulseRequest request, ShowState state, IHubContext<ShowHub> hub) =>
{
    var pulse = state.TryPulse(request);
    if (pulse is null) return Results.Conflict(new { error = "Sesión, hora o intervalo no válido" });
    await hub.Clients.Group(ShowHub.Audience).SendAsync("Pulse", pulse);
    return Results.Ok(pulse);
});
app.Run();

public sealed record PulseRequest(string SessionId, long StartUnixMs);
public sealed record PulseCommand(long Sequence, long StartUnixMs, int DurationMs);
public sealed record StartResult(string SessionId, long Sequence);
public sealed record ShowStatus(int Ready, bool Running);

public sealed class ShowState
{
    private readonly object gate = new();
    private readonly ConcurrentDictionary<string, byte> ready = new();
    private string? sessionId;
    private long sequence;
    private long lastTarget;
    public void Add(string id) => ready.TryAdd(id, 0);
    public void Remove(string id) => ready.TryRemove(id, out _);
    public ShowStatus Status() { lock (gate) return new(ready.Count, sessionId != null); }
    public StartResult Start()
    {
        lock (gate)
        {
            sessionId = Guid.NewGuid().ToString("N");
            // Conservar lastTarget entre sesiones para limitar la frecuencia global.
            return new(sessionId, ++sequence);
        }
    }
    public long Stop() { lock (gate) { sessionId = null; return ++sequence; } }
    public PulseCommand? TryPulse(PulseRequest request)
    {
        lock (gate)
        {
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (sessionId == null || request.SessionId != sessionId ||
                request.StartUnixMs < now + 150 || request.StartUnixMs > now + 2000 ||
                request.StartUnixMs - lastTarget < 1800) return null;
            lastTarget = request.StartUnixMs;
            return new(++sequence, lastTarget, 400);
        }
    }
}

public sealed class ShowHub(ShowState state) : Hub
{
    public const string Audience = "audience";
    public long Clock() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public async Task Ready()
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, Audience);
        state.Add(Context.ConnectionId);
    }
    public async Task Leave()
    {
        state.Remove(Context.ConnectionId);
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, Audience);
    }
    public override Task OnDisconnectedAsync(Exception? exception)
    {
        state.Remove(Context.ConnectionId);
        return base.OnDisconnectedAsync(exception);
    }
}
