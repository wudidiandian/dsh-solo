using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;

class MakeIcon {
    static void Main(string[] args) {
        int[] sizes = {16,20,24,32,40,48,64,96,128,256};
        using (var original = Image.FromFile(args[0]))
        using (var file = new BinaryWriter(File.Create(args[1]))) {
            file.Write((ushort)0);
            file.Write((ushort)1);
            file.Write((ushort)sizes.Length);
            int offset = 6 + 16 * sizes.Length;
            foreach (int size in sizes) {
                using (var bitmap = new Bitmap(size,size))
                using (var graphics = Graphics.FromImage(bitmap))
                using (var buffer = new MemoryStream()) {
                    graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    graphics.PixelOffsetMode = PixelOffsetMode.Half;
                    graphics.DrawImage(original,0,0,size,size);
                    bitmap.Save(buffer, ImageFormat.Png);
                    var png = buffer.ToArray();
                    file.Write((byte)(size % 256));
                    file.Write((byte)(size % 256));
                    file.Write((ushort)0);
                    file.Write((ushort)1);
                    file.Write((ushort)32);
                    file.Write(png.Length);
                    file.Write(offset);
                    var entry = file.BaseStream.Position;
                    file.BaseStream.Position = offset;
                    file.Write(png);
                    offset += png.Length;
                    file.BaseStream.Position = entry;
                }
            }
        }
    }
}
