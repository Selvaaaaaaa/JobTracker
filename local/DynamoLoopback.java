import java.lang.reflect.Field;
import org.eclipse.jetty.server.Connector;
import org.eclipse.jetty.server.Server;
import org.eclipse.jetty.server.ServerConnector;
import software.amazon.dynamodb.services.local.main.ServerRunner;
import software.amazon.dynamodb.services.local.server.DynamoDBProxyServer;

// The standalone emulator CLI has no bind-address option.
// Fail before opening a socket if a future emulator version changes its layout.
class DynamoLoopback {
    public static void main(String[] args) throws Exception {
        DynamoDBProxyServer emulator = ServerRunner.createServerFromCommandLineArgs(args);
        Field serverField = DynamoDBProxyServer.class.getDeclaredField("server");
        serverField.setAccessible(true);
        Server server = (Server) serverField.get(emulator);
        Connector[] connectors = server.getConnectors();
        if (connectors.length != 1 || !(connectors[0] instanceof ServerConnector http)) {
            throw new IllegalStateException("Cannot constrain the emulator to loopback");
        }
        http.setHost("127.0.0.1");
        emulator.start();
        emulator.join();
    }
}
