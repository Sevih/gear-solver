using System;
using System.IO;
using System.Text;
using System.Threading;

namespace GearSolverCapture
{
    /// <summary>The capture folder's writes. Nothing from the game here, so
    /// tools/capture-steam-test runs them for real.
    /// An antivirus or a sync tool that just opened a file makes a write fail
    /// for a moment (seen on 22/12: 10 snapshots lost in one session, each until
    /// its next response): wait and try again. Off the game's thread, so
    /// waiting costs nothing.</summary>
    internal static class CaptureFiles
    {
        /// <summary>Tries after the first: 50, 100, 200, 400, 800, 1600 ms.</summary>
        internal const int WriteRetries = 6;

        private static void Retry(Action write)
        {
            for (var attempt = 0; ; attempt++)
            {
                try { write(); return; }
                catch (Exception e) when ((e is IOException || e is UnauthorizedAccessException) && attempt < WriteRetries)
                {
                    Thread.Sleep(50 << attempt);
                }
            }
        }

        /// <summary>Write to a temp file then swap it in, so a reader (the
        /// desktop app polls these files) never sees a half-written JSON.</summary>
        internal static void AtomicWrite(string file, string content)
        {
            var tmp = file + ".tmp";
            Retry(() =>
            {
                File.WriteAllText(tmp, content, new UTF8Encoding(false));
                if (File.Exists(file)) File.Replace(tmp, file, null);
                else File.Move(tmp, file);
            });
        }

        /// <summary>Append one whole line. Only the opening is tried again: a
        /// line is never written twice.</summary>
        internal static void Append(string file, string line)
        {
            FileStream f = null;
            Retry(() => f = new FileStream(file, FileMode.Append, FileAccess.Write, FileShare.Read | FileShare.Delete));
            using (f)
            {
                var bytes = new UTF8Encoding(false).GetBytes(line);
                f.Write(bytes, 0, bytes.Length);
            }
        }

        /// <summary>Empty the journal, then write the snapshot that supersedes
        /// it. A journal still held after every try costs nothing but itself
        /// (<paramref name="warn"/>): the snapshot is written all the same, or
        /// the app would keep the previous login's inventory.</summary>
        internal static void WriteLogin(string journal, string file, string content, Action<string> warn)
        {
            try
            {
                Retry(() => { if (File.Exists(journal)) File.WriteAllText(journal, ""); });
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                warn($"journal not emptied: {e.Message}");
            }
            AtomicWrite(file, content);
        }
    }
}
