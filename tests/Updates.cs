using System;
using System.Reflection;

class UpdateTests {
    static void Main(string[] args) {
        var feed=Assembly.LoadFile(System.IO.Path.GetFullPath(args[0])).GetType("ReleaseFeed",true);
        var validate=feed.GetMethod("Valid");
        var parse=feed.GetMethod("Parse");
        foreach(string bad in new[]{"","./bad","test/../other","https://github.com/a/b","owner/name?token","x/y#tab"})
            if((bool)validate.Invoke(null,new object[]{bad}))throw new Exception("Untrusted repository accepted");
        if(!(bool)validate.Invoke(null,new object[]{"owner/ResearchMate"})) throw new Exception("Valid repository rejected");
        var issues=feed.GetMethod("Issues");
        if((string)issues.Invoke(null,new object[]{"owner/ResearchMate"})!="https://github.com/owner/ResearchMate/issues/new/choose")
            throw new Exception("Wrong feedback link");
        try {issues.Invoke(null,new object[]{"x/../other"});throw new Exception("Invalid feedback link");}
        catch(TargetInvocationException e) {if(!(e.InnerException is ArgumentException))throw;}
        var v=(Version)parse.Invoke(null,new object[]{"{\"draft\":false,\"prerelease\":false,\"tag_name\":\"v0.10.0\"}"});
        if(v<=new Version(0,3,0))throw new Exception("Semantic comparison failed");
        foreach(string bad in new[]{
            "{\"draft\":true,\"prerelease\":false,\"tag_name\":\"v9.0.0\"}",
            "{\"draft\":false,\"prerelease\":true,\"tag_name\":\"v9.0.0\"}",
            "{\"draft\":false,\"prerelease\":false,\"tag_name\":\"nightly\"}"}) {
            try {parse.Invoke(null,new object[]{bad});}
            catch(TargetInvocationException e) {if(e.InnerException is System.IO.InvalidDataException)continue;throw;}
            throw new Exception("Invalid release accepted");
        }
        Console.WriteLine("PASS update repository validation, numeric version order and stable-only parsing");
    }
}
