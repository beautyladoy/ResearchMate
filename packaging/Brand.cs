// Draw the Windows multi-resolution mark from the same paths as the splash.
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Collections.Generic;

class Brand {
    static byte[] Render(int size) {
        using(var bmp=new Bitmap(size,size))
        using(var g=Graphics.FromImage(bmp))
        using(var tile=new GraphicsPath())
        using(var book=new GraphicsPath())
        using(var right=new GraphicsPath())
        using(var star=new GraphicsPath())
        using(var bg=new LinearGradientBrush(new Point(48,0), new Point(210,250),Color.FromArgb(145,107,239),Color.FromArgb(65,35,129)))
        using(var mint=new SolidBrush(Color.FromArgb(104,241,212)))
        using(var lilac=new SolidBrush(Color.FromArgb(197,183,255)))
        using(var result=new MemoryStream()) {
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.ScaleTransform(size/256f,size/256f);
            tile.AddArc(5,5,116,116,180,90);tile.AddArc(135,5,116,116,270,90);
            tile.AddArc(135,135,116,116,0,90);tile.AddArc(5,135,116,116,90,90);
            tile.CloseFigure(); g.FillPath(bg,tile);
            book.AddBezier(37,100,68,99,100,109,122,132);
            book.AddLine(122,132,122,213);
            book.AddBezier(122,213,99,194,60,182,37,183);
            book.CloseFigure();g.FillPath(Brushes.White,book);
            right.AddBezier(134,148,153,130,185,117,219,116);
            right.AddLine(219,116,219,183);
            right.AddBezier(219,183,188,183,157,194,134,213);
            right.CloseFigure();g.FillPath(lilac,right);
            star.AddBezier(153,32,159,65,164,72,199,80);
            star.AddBezier(199,80,164,87,159,96,153,130);
            star.AddBezier(153,130,145,96,140,87,107,80);
            star.AddBezier(107,80,140,72,145,65,153,32);
            g.FillPath(mint,star);
            if(size>=32)g.FillEllipse(Brushes.White,76,59,14,14);
            bmp.Save(result,ImageFormat.Png);
            return result.ToArray();
        }
    }
    static void Main() {
        var images=new List<byte[]>();
        var sizes=new[]{16,20,24,32,40,48,64,96,128,256};
        foreach(int size in sizes)images.Add(Render(size));
        using(var writer=new BinaryWriter(File.Create("desktop/ResearchMate.ico"))) {
            writer.Write((ushort)0);writer.Write((ushort)1);writer.Write((ushort)sizes.Length);
            int offset=6+16*sizes.Length;
            for(int i=0;i<sizes.Length;i++){
                writer.Write((byte)sizes[i]);writer.Write((byte)sizes[i]);writer.Write((ushort)0);
                writer.Write((ushort)1);writer.Write((ushort)32);writer.Write(images[i].Length);
                writer.Write(offset);offset+=images[i].Length;
            }
            foreach(var bytes in images)writer.Write(bytes);
        }
        File.WriteAllBytes("ui/mark.png",images[images.Count-1]);
    }
}
