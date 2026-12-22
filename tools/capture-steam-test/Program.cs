using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace GearSolverCapture
{
    /// <summary>One file held open by "another program" (FileShare.None), as an
    /// antivirus or a sync tool does. Exit code 1 if a case fails.</summary>
    internal static class Program
    {
        private static int _failed;

        private static void Case(string name, Action<string> run)
        {
            var dir = Directory.CreateTempSubdirectory("gs-capture-").FullName;
            try { run(dir); Console.WriteLine($"ok    {name}"); }
            catch (Exception e) { _failed++; Console.WriteLine($"FAIL  {name}: {e.Message}"); }
            finally { Directory.Delete(dir, true); }
        }

        private static void Equal(string expected, string actual)
        {
            if (expected != actual) throw new Exception($"expected \"{expected}\", got \"{actual}\"");
        }

        /// <summary>Hold <paramref name="file"/> for <paramref name="ms"/>.</summary>
        private static Task Hold(string file, int ms)
        {
            var held = new FileStream(file, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
            return Task.Run(() => { Thread.Sleep(ms); held.Dispose(); });
        }

        private static int Main()
        {
            Case("a login empties the journal and writes the snapshot", dir =>
            {
                var journal = Path.Combine(dir, "equip-events.ndjson");
                var snapshot = Path.Combine(dir, "user_item.json");
                File.WriteAllText(journal, "{\"seq\":1}\n");
                File.WriteAllText(snapshot, "old");
                CaptureFiles.WriteLogin(journal, snapshot, "new", m => throw new Exception(m));
                Equal("", File.ReadAllText(journal));
                Equal("new", File.ReadAllText(snapshot));
            });

            Case("a journal held for a moment is emptied once it is free", dir =>
            {
                var journal = Path.Combine(dir, "equip-events.ndjson");
                var snapshot = Path.Combine(dir, "user_item.json");
                File.WriteAllText(journal, "{\"seq\":1}\n");
                var held = Hold(journal, 300);
                CaptureFiles.WriteLogin(journal, snapshot, "new", m => throw new Exception(m));
                held.Wait();
                Equal("", File.ReadAllText(journal));
                Equal("new", File.ReadAllText(snapshot));
            });

            Case("a journal held for good doesn't cost the snapshot", dir =>
            {
                var journal = Path.Combine(dir, "equip-events.ndjson");
                var snapshot = Path.Combine(dir, "user_item.json");
                File.WriteAllText(snapshot, "old");
                string warning = null;
                using (new FileStream(journal, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
                    CaptureFiles.WriteLogin(journal, snapshot, "new", m => warning = m);
                Equal("new", File.ReadAllText(snapshot));
                if (warning == null) throw new Exception("no warning");
            });

            Case("a line waits for its file and is written once", dir =>
            {
                var journal = Path.Combine(dir, "equip-events.ndjson");
                var held = Hold(journal, 300);
                CaptureFiles.Append(journal, "a\n");
                held.Wait();
                CaptureFiles.Append(journal, "b\n");
                Equal("a\nb\n", File.ReadAllText(journal));
            });

            return _failed == 0 ? 0 : 1;
        }
    }
}
