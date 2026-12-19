# Host readouts for the EVA command deck on Windows: one JSON line on stdout.
# Win32 calls straight from kernel32 / powrprof / iphlpapi: no WMI (it costs 1.5 s a call).
# Cumulative counters (cpu times, net bytes) are turned into rates by machine.js.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
public static class EvaHost {
  [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
  [StructLayout(LayoutKind.Sequential)] struct MEM { public uint len, load; public ulong totalPhys, availPhys, totalPage, availPage, totalVirt, availVirt, availExt; }
  [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref MEM m);
  [StructLayout(LayoutKind.Sequential)] struct PWR { public byte ac, flag, pct, saver; public uint life, full; }
  [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out PWR p);
  [StructLayout(LayoutKind.Sequential)] struct PPI { public uint number, maxMhz, curMhz, limMhz, maxIdle, curIdle; }
  [DllImport("powrprof.dll")] static extern int CallNtPowerInformation(int level, IntPtr inb, int inl, IntPtr outb, int outl);
  [DllImport("iphlpapi.dll")] static extern int GetBestInterface(uint dest, out uint index);

  // The adapter Windows routes 0.0.0.0 through, as `route -n get default` names it on macOS.
  static string Net() {
    uint best;
    if (GetBestInterface(0, out best) != 0) return "null,null,null"; // no default route
    foreach (var n in NetworkInterface.GetAllNetworkInterfaces()) {
      if (!n.Supports(NetworkInterfaceComponent.IPv4) || n.GetIPProperties().GetIPv4Properties().Index != best) continue;
      var s = n.GetIPv4Statistics();
      return string.Format("{0},{1},{2}", best, s.BytesReceived, s.BytesSent);
    }
    return "null,null,null";
  }

  public static string Read() {
    long idle, kernel, user;
    // No CPU times, no reading: the run fails and machine.js keeps the last one.
    if (!GetSystemTimes(out idle, out kernel, out user)) throw new Exception("GetSystemTimes failed");
    // A failed memory call leaves memTotal 0, which machine.js already shows as no reading.
    MEM m = new MEM(); m.len = (uint)Marshal.SizeOf(typeof(MEM)); GlobalMemoryStatusEx(ref m);
    // A failed call leaves zeros, which would read as "on battery, 0%": report unknown instead.
    PWR p; if (!GetSystemPowerStatus(out p)) { p.ac = 255; p.pct = 255; p.life = uint.MaxValue; }
    int cores = Environment.ProcessorCount, size = Marshal.SizeOf(typeof(PPI));
    IntPtr buf = Marshal.AllocHGlobal(cores * size);
    uint max = 0, limit = 0;
    // ProcessorInformation: the first core's top speed and the speed the power policy or heat caps it to.
    if (CallNtPowerInformation(11, IntPtr.Zero, 0, buf, cores * size) == 0) {
      var q = (PPI)Marshal.PtrToStructure(buf, typeof(PPI)); max = q.maxMhz; limit = q.limMhz;
    }
    Marshal.FreeHGlobal(buf);
    var net = Net().Split(',');
    return string.Format("{{\"idle\":{0},\"kernel\":{1},\"user\":{2},\"memTotal\":{3},\"memAvail\":{4},\"ac\":{5},\"percent\":{6},\"life\":{7},\"maxMhz\":{8},\"limitMhz\":{9},\"nic\":{10},\"rx\":{11},\"tx\":{12}}}",
      idle, kernel, user, m.totalPhys, m.availPhys, p.ac, p.pct, (int)p.life, max, limit, net[0], net[1], net[2]);
  }
}
'@
[EvaHost]::Read()
